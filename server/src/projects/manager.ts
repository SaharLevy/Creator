import { randomBytes } from "node:crypto";
import {
  characterStatusSchema,
  errorCodeSchema,
  fieldKindSchema,
  ledgerReasonSchema,
  projectStatusSchema,
  templateStatusSchema,
} from "@creator/shared";
import { Types } from "mongoose";
import { Repo as CharacterRepo } from "../characters/repo.js";
import type { CharacterDoc } from "../characters/types.js";
import { Manager as LedgerManager } from "../creditLedger/manager.js";
import {
  overlayLines,
  Manager as RenderJobManager,
  toOverlayConfig,
} from "../renderJobs/manager.js";
import { Repo as RenderJobRepo } from "../renderJobs/repo.js";
import type { VideoJobDoc } from "../renderJobs/types.js";
import { getStorage } from "../storage/index.js";
import { Repo as TemplateRepo } from "../templates/repo.js";
import type { TemplateField } from "../templates/types.js";
import { BadRequestError, ConflictError, NotFoundError } from "../utils/customErrors.js";
import { isDuplicateKeyError } from "../utils/duplicateKey.js";
import { toIdString } from "../utils/ids.js";
import type { PaginationQuery } from "../utils/validators.js";
import { Repo } from "./repo.js";
import type {
  CreateProjectInput,
  FieldValues,
  OverlayConfigResponse,
  ProjectDoc,
  ProjectResponse,
  PublicProjectResponse,
  RequestRenderBody,
  UpdateOverlayBody,
} from "./types.js";

/** Long enough that a render claimed a second ago still has its job write in flight. */
export const ORPHAN_AFTER_MS = 5 * 60 * 1000;

/** 64 random bits make a collision near-impossible; a few tries make it certain we never 500 on one. */
const SHARE_SLUG_ATTEMPTS = 3;

/** Download links, poster thumbnails and the owner's player: long enough for one visit to a page. */
const BROWSER_URL_TTL_SECONDS = 60 * 60;

/** The share page's video and poster: a guest may open the link and press play much later. */
const SHARE_URL_TTL_SECONDS = 24 * 60 * 60;

/** The overlay text stays on screen at least this long before the video ends. */
const MIN_TEXT_SECONDS = 1;

export class Manager {
  static findById(id: Types.ObjectId, userId: Types.ObjectId): Promise<ProjectDoc> {
    return Repo.findById(id, userId);
  }

  static listByUser(userId: Types.ObjectId, page: PaginationQuery): Promise<ProjectDoc[]> {
    return Repo.listByUser(userId, page);
  }

  /**
   * Snapshots the template's recipe at creation, so a later template
   * change never silently alters this project. Characters must be the
   * user's own; whether their sheets are ready is checked at render time.
   */
  static async create(userId: Types.ObjectId, newProject: CreateProjectInput): Promise<ProjectDoc> {
    const template = await TemplateRepo.findById(newProject.templateId);
    if (template.status === templateStatusSchema.enum.retired) {
      throw new NotFoundError(errorCodeSchema.enum.template_not_found);
    }
    await CharacterRepo.findManyOwned(newProject.characterIds, userId);
    checkFieldValues(template.fieldSchema, newProject.fieldValues);

    const slugBase = newProject.fieldValues.name ?? template.slug;
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await Repo.create({
          userId,
          templateId: template._id,
          templateVersion: template.version,
          pipelineSnapshot: {
            sourceVideoKey: template.sourceVideoKey,
            durationSeconds: template.durationSeconds,
            resolution: template.resolution,
            aspectRatio: template.aspectRatio,
            seed: template.seed,
            audio: template.audio,
            steps: template.pipeline.map((s) => s.toObject()),
            fieldSchema: template.fieldSchema.map((f) => f.toObject()),
          },
          characterIds: newProject.characterIds,
          fieldValues: newProject.fieldValues,
          shareSlug: shareSlugFor(slugBase),
        });
      } catch (err) {
        if (attempt >= SHARE_SLUG_ATTEMPTS || !isDuplicateKeyError(err, "shareSlug")) throw err;
      }
    }
  }

  /**
   * Until a master exists nothing is baked in, so every answer is free to
   * change, including after a failed first render. Once there is a master,
   * the words change through the overlay (free) or a new render (paid).
   */
  static async updateFieldValues(
    id: Types.ObjectId,
    userId: Types.ObjectId,
    fieldValues: FieldValues
  ): Promise<ProjectDoc> {
    const project = await Repo.findById(id, userId);
    if (project.status === projectStatusSchema.enum.rendering) {
      throw new ConflictError(errorCodeSchema.enum.render_in_progress);
    }
    if (project.masterKey) throw new ConflictError(errorCodeSchema.enum.project_rendered);
    checkFieldValues(project.pipelineSnapshot.fieldSchema, fieldValues);
    const updated = await Repo.updateFieldValues(id, userId, fieldValues);
    if (!updated) throw new ConflictError(errorCodeSchema.enum.render_in_progress);
    return updated;
  }

  /**
   * The paid button. One job in flight per project, enforced by the claim:
   * a second click finds the project already `rendering`. New answers and
   * a new look ride on the claim, which is the only way a `diegetic` answer
   * changes once the video exists. Stored there — in `pending` once a video
   * exists — they are what the worker renders and draws, whatever happens
   * to the page that asked. The claim also needs the master read here: a
   * miss means a delete or a finished render got in between, refunded as
   * `render_in_progress`.
   *
   * Charged at the template's current price, before the claim, so a user
   * without the credits never moves the project. A click that loses the
   * claim race is refunded at once; an ordinary second click is refused
   * before it is charged.
   */
  static async requestRender(
    id: Types.ObjectId,
    userId: Types.ObjectId,
    update: RequestRenderBody = {}
  ): Promise<VideoJobDoc> {
    const project = await Repo.findById(id, userId);
    if (project.status === projectStatusSchema.enum.rendering) {
      throw new ConflictError(errorCodeSchema.enum.render_in_progress);
    }
    if (update.fieldValues) {
      checkFieldValues(project.pipelineSnapshot.fieldSchema, update.fieldValues);
    }
    if (update.overlayConfig) {
      checkOverlayConfig(update.overlayConfig, project.pipelineSnapshot.durationSeconds);
    }
    const characters = await CharacterRepo.findManyOwned(project.characterIds, userId);
    const notReady = characters.find(
      (c) => c.status !== characterStatusSchema.enum.ready || c.sheetKeys.length === 0
    );
    if (notReady) throw new ConflictError(errorCodeSchema.enum.character_not_ready);
    const template = await TemplateRepo.findById(project.templateId);
    const charge = await LedgerManager.charge(
      userId,
      template.costCredits,
      ledgerReasonSchema.enum.render
    );
    const claimed = await Repo.claimForRender(
      id,
      userId,
      project.masterKey ?? null,
      charge.jobId,
      update
    );
    if (!claimed) {
      await LedgerManager.refund(userId, charge);
      throw new ConflictError(errorCodeSchema.enum.render_in_progress);
    }
    const ordered = claimed.characterIds.map(
      (characterId) => characters.find((c) => c._id.equals(characterId)) as CharacterDoc
    );
    return RenderJobManager.createVideoJob(claimed, ordered, charge);
  }

  /**
   * The free path: the look of the text, and the words of `overlay` fields.
   * On a draft it is only saved. Once there is a master, the project is
   * claimed as `rendering` and a re-export job redraws the text over it; the
   * client polls `/status` as it does for a render. A changed `diegetic`
   * field is refused there: that text is inside the video, and only a paid
   * render changes it. The project's master is only ever one whose export
   * was made, so a render refunded after its edit step can't be finished
   * here for free.
   *
   * A draft save that finds the project moved (a render claimed it, or
   * finished and left a master) starts over, so the answer matches what
   * the project is now.
   */
  static async updateOverlay(
    id: Types.ObjectId,
    userId: Types.ObjectId,
    update: UpdateOverlayBody
  ): Promise<ProjectDoc> {
    const project = await Repo.findById(id, userId);
    if (project.status === projectStatusSchema.enum.rendering) {
      throw new ConflictError(errorCodeSchema.enum.render_in_progress);
    }
    checkOverlayConfig(update.overlayConfig, project.pipelineSnapshot.durationSeconds);
    if (update.fieldValues) {
      checkFieldValues(project.pipelineSnapshot.fieldSchema, update.fieldValues);
    }
    if (!project.masterKey) {
      const updated = await Repo.updateOverlay(id, userId, update);
      return updated ?? Manager.updateOverlay(id, userId, update);
    }
    if (update.fieldValues) checkNoDiegeticChange(project, update.fieldValues);
    const jobId = new Types.ObjectId();
    const claimed = await Repo.claimForOverlay(id, userId, project.masterKey, jobId, update);
    if (!claimed) throw new ConflictError(errorCodeSchema.enum.render_in_progress);
    await RenderJobManager.createReExportJob(claimed, jobId);
    return claimed;
  }

  /**
   * The newest render, for the status the projects page polls. The project
   * is read first, so a deleted project answers 404 even though its jobs are
   * kept, and a missing one always answers `project_not_found`: read in
   * parallel, whichever lookup failed first chose the code.
   */
  static async findLatestByProject(
    id: Types.ObjectId,
    userId: Types.ObjectId
  ): Promise<VideoJobDoc> {
    await Repo.findById(id, userId);
    return RenderJobRepo.findLatestByProject(id, userId);
  }

  /** Saved under the share slug, so the file is named after the video rather than its key. */
  static async downloadUrl(id: Types.ObjectId, userId: Types.ObjectId): Promise<string> {
    const project = await Repo.findById(id, userId);
    if (!project.exportKey) throw new NotFoundError(errorCodeSchema.enum.export_not_ready);
    return getStorage().signedBrowserUrl(
      project.exportKey,
      BROWSER_URL_TTL_SECONDS,
      `${project.shareSlug}.mp4`
    );
  }

  /**
   * A hard delete: the video holds the user's face, and the share link must
   * stop working at once. Three steps, each safe to crash after:
   * 1. Clear the output keys, conditional on no render running, so nothing
   *    points at the files any more. A crash here leaves a project with no
   *    outputs, which the user can delete again.
   * 2. Delete everything under the project's folder.
   * 3. Delete the row. A render claimed after step 1 keeps it and gets 409;
   *    the render writes fresh keys, so none ever point at deleted files.
   *
   * The `renderJobs` and `renderSteps` rows stay: they are what each vendor
   * call cost, which the credit ledger reconciles against. Their prompts
   * hold the typed answers, so a later account deletion must purge them.
   */
  static async deleteProject(id: Types.ObjectId, userId: Types.ObjectId): Promise<void> {
    await Repo.findById(id, userId);
    if (!(await Repo.clearOutputs(id, userId))) {
      throw new ConflictError(errorCodeSchema.enum.render_in_progress);
    }
    await RenderJobManager.deleteProjectFiles(id);
    if (!(await Repo.deleteProject(id, userId))) {
      throw new ConflictError(errorCodeSchema.enum.render_in_progress);
    }
  }

  /**
   * The share page's data. Gated on the files, not the status: a link is
   * permanent, and a re-render in flight or a failed redo must not take
   * down a video that was already sent to guests. A slug with no finished
   * video is the same 404 as one that doesn't exist.
   *
   * The lines come from the last step with overlay defaults, because each
   * FFmpeg step redraws the export and the last one is what guests see.
   */
  static async findByShareSlug(shareSlug: string): Promise<PublicProjectResponse> {
    const project = await Repo.findByShareSlug(shareSlug);
    if (!project?.exportKey || !project.posterKey) {
      throw new NotFoundError(errorCodeSchema.enum.project_not_found);
    }
    const storage = getStorage();
    const [template, posterUrl, videoUrl] = await Promise.all([
      TemplateRepo.findById(project.templateId),
      storage.signedBrowserUrl(project.posterKey, SHARE_URL_TTL_SECONDS),
      storage.signedBrowserUrl(project.exportKey, SHARE_URL_TTL_SECONDS),
    ]);
    const lineFields =
      project.pipelineSnapshot.steps.findLast((s) => s.overlayDefaults)?.overlayDefaults
        ?.lineFields ?? [];
    return {
      shareSlug: project.shareSlug,
      templateTitle: template.title,
      ...overlayLines(lineFields, project.fieldValues),
      posterUrl,
      videoUrl,
      createdAt: project.createdAt.toISOString(),
    };
  }

  /** Storage keys never leave the server; the poster and the export go out as signed URLs. */
  static async toResponse(project: ProjectDoc): Promise<ProjectResponse> {
    const [posterUrl, videoUrl] = await Promise.all([
      browserUrl(project.posterKey),
      browserUrl(project.exportKey),
    ]);
    return {
      _id: toIdString(project._id),
      userId: toIdString(project.userId),
      templateId: toIdString(project.templateId),
      templateVersion: project.templateVersion,
      characterIds: project.characterIds.map(toIdString),
      fieldValues: Object.fromEntries(project.fieldValues),
      overlayConfig: project.overlayConfig ? toOverlayConfig(project.overlayConfig) : null,
      posterUrl,
      videoUrl,
      shareSlug: project.shareSlug,
      status: project.status,
      failureCode: project.failureCode ?? null,
      createdAt: project.createdAt.toISOString(),
      updatedAt: project.updatedAt.toISOString(),
    };
  }

  /**
   * Reconciler sweep. A project `rendering` for longer than the cutoff with
   * no live job was orphaned by a failed job write. It is marked `failed`
   * so the paid button works again. Running twice is harmless.
   */
  static async failOrphans(now = new Date()): Promise<number> {
    const stale = await Repo.listRenderingBefore(new Date(now.getTime() - ORPHAN_AFTER_MS));
    let failed = 0;
    for (const project of stale) {
      if (await RenderJobRepo.hasActiveVideoJob(project._id)) continue;
      if (await Repo.failOrphan(project._id)) failed += 1;
    }
    return failed;
  }
}

/**
 * The template's `fieldSchema` rules. A key it doesn't name is refused: it
 * would be stored and sent back on every response, and a key with `.` or a
 * leading `$` makes Mongoose throw a 500 instead of a 400.
 */
function checkFieldValues(fieldSchema: TemplateField[], fieldValues: FieldValues): void {
  const known = new Set(fieldSchema.map((field) => field.key));
  const unknown = Object.keys(fieldValues).filter((key) => !known.has(key));
  if (unknown.length > 0) {
    throw new BadRequestError(
      errorCodeSchema.enum.field_unknown,
      unknown.map((key) => `${key}: not a field of this template`)
    );
  }
  for (const field of fieldSchema) {
    const value = fieldValues[field.key];
    if (field.required && !value) {
      throw new BadRequestError(errorCodeSchema.enum.field_required, [`${field.key}: required`]);
    }
    if (value !== undefined && value.length > field.maxLength) {
      throw new BadRequestError(errorCodeSchema.enum.field_too_long, [
        `${field.key}: at most ${field.maxLength} characters`,
      ]);
    }
  }
}

/** A stored file the owner's browser may fetch for the next hour, or null before it exists. */
function browserUrl(key: string | null | undefined): Promise<string> | null {
  return key ? getStorage().signedBrowserUrl(key, BROWSER_URL_TTL_SECONDS) : null;
}

/**
 * Refused here so it never reaches FFmpeg: text that would show for under
 * a second. The font needs no check here: zod already refused a name
 * outside `overlayFontSchema`, and `FONTS` maps every member to a file. The
 * poster frame is taken
 * at most a second after `showAt`, so this also keeps the text on the
 * poster the share card uses.
 */
function checkOverlayConfig(overlayConfig: OverlayConfigResponse, durationSeconds: number): void {
  const latestShowAt = durationSeconds - MIN_TEXT_SECONDS;
  if (overlayConfig.showAt > latestShowAt) {
    throw new BadRequestError(errorCodeSchema.enum.validation_failed, [
      `overlayConfig.showAt: must be at most ${latestShowAt} seconds`,
    ]);
  }
}

/** A missing answer and an empty one are the same text on screen, so they compare equal. */
function checkNoDiegeticChange(project: ProjectDoc, fieldValues: FieldValues): void {
  const changed = project.pipelineSnapshot.fieldSchema.filter(
    (field) =>
      field.kind === fieldKindSchema.enum.diegetic &&
      (project.fieldValues.get(field.key) ?? "") !== (fieldValues[field.key] ?? "")
  );
  if (changed.length > 0) {
    throw new ConflictError(
      errorCodeSchema.enum.diegetic_change,
      changed.map((field) => `${field.key}: part of the video`)
    );
  }
}

/**
 * Readable plus random: two people called Noam collide, and without the
 * suffix anyone could guess strangers' links from common names. Eight bytes
 * (64 bits), the low end of the usual guidance for a secret link. The name
 * in the URL is deliberate: it is also drawn on the video the link opens.
 */
function shareSlugFor(name: string): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "video";
  return `${base}-${randomBytes(8).toString("hex")}`;
}
