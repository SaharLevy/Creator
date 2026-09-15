import { randomBytes } from "node:crypto";
import { Types } from "mongoose";
import { Repo as CharacterRepo } from "../characters/repo.js";
import { Manager as RenderJobManager } from "../renderJobs/manager.js";
import { Repo as RenderJobRepo } from "../renderJobs/repo.js";
import type { RenderJobDoc, RenderJobStatusResponse } from "../renderJobs/types.js";
import { getStorage } from "../storage/index.js";
import { Repo as TemplateRepo } from "../templates/repo.js";
import type { TemplateDoc } from "../templates/types.js";
import { BadRequestError, ConflictError, NotFoundError } from "../utils/customErrors.js";
import { Repo } from "./repo.js";
import type { OverlayConfig, ProjectDoc, ProjectResponse, PublicProjectResponse } from "./types.js";

const DOWNLOAD_URL_TTL_SECONDS = 60 * 60;
const SHARE_URL_TTL_SECONDS = 24 * 60 * 60;

export interface CreateProjectInput {
  templateId: string;
  characterIds: string[];
  fieldValues: Record<string, string>;
}

export interface UpdateOverlayInput {
  overlayConfig: OverlayConfig;
  fieldValues?: Record<string, string> | undefined;
}

export class Manager {
  static async getOwned(id: string, userId: string | Types.ObjectId): Promise<ProjectDoc> {
    const project = await Repo.findById(id);
    if (project === null || !project.userId.equals(userId)) {
      throw new NotFoundError("Project not found", "project_not_found");
    }
    return project;
  }

  static listForUser(userId: string | Types.ObjectId): Promise<ProjectDoc[]> {
    return Repo.listByUser(userId);
  }

  /**
   * Snapshots the template's recipe at creation, so a later template
   * change never silently alters this project. Characters must be the
   * user's own and `ready` — a pending sheet is caught here, not at the
   * vendor.
   */
  static async create(
    userId: string | Types.ObjectId,
    input: CreateProjectInput
  ): Promise<ProjectDoc> {
    const template = await TemplateRepo.findById(input.templateId);
    if (template === null || template.status !== "live") {
      throw new NotFoundError("Template not found", "template_not_found");
    }

    const characters = await CharacterRepo.findManyByIds(input.characterIds);
    if (characters.length !== input.characterIds.length) {
      throw new NotFoundError("Character not found", "character_not_found");
    }
    for (const c of characters) {
      if (!c.userId.equals(userId))
        throw new NotFoundError("Character not found", "character_not_found");
    }

    checkFieldValues(template, input.fieldValues);

    return Repo.create({
      userId: new Types.ObjectId(userId),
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
      },
      characterIds: input.characterIds.map((id) => new Types.ObjectId(id)),
      fieldValues: input.fieldValues,
      overlayConfig: null,
      shareSlug: shareSlugFor(input.fieldValues.name ?? template.slug),
    });
  }

  /**
   * Until a master exists nothing is baked in, so every answer is free to
   * change — including after a failed first render. Once there is a master,
   * `updateOverlay` or `requestRender`.
   */
  static async updateFieldValues(
    project: ProjectDoc,
    fieldValues: Record<string, string>
  ): Promise<ProjectDoc> {
    if (project.status === "rendering") {
      throw new ConflictError("A render is already in progress", "render_in_progress");
    }
    if (project.masterKey != null) {
      throw new ConflictError(
        "Project has been rendered; use overlay or render",
        "project_not_draft"
      );
    }
    const template = await Manager.templateOf(project);
    checkFieldValues(template, fieldValues);
    const updated = await Repo.setFieldValues(project._id, fieldValues);
    if (updated === null) throw new NotFoundError("Project not found", "project_not_found");
    return updated;
  }

  /**
   * The paid button. One job in flight per project. Credits are not yet
   * reserved here — the ledger is the money phase, and this is where the
   * reserve call goes.
   */
  static async requestRender(project: ProjectDoc): Promise<RenderJobDoc> {
    if (project.status === "rendering") {
      throw new ConflictError("A render is already in progress", "render_in_progress");
    }
    const characters = await CharacterRepo.findManyByIds(project.characterIds);
    const notReady = characters.find((c) => c.status !== "ready" || c.sheetKeys.length === 0);
    if (characters.length !== project.characterIds.length || notReady !== undefined) {
      throw new ConflictError("A character's sheet is not ready", "character_not_ready");
    }
    const ordered = project.characterIds.map(
      (id) => characters.find((c) => c._id.equals(id)) as (typeof characters)[number]
    );
    return RenderJobManager.createRenderJob(project, ordered);
  }

  /**
   * The free path. A changed value on a `diegetic` field is a 409 — that
   * text lives inside the video and only a render can change it. Overlay
   * fields and the overlay config are saved and, if a master exists, FFmpeg
   * redraws over it; on a draft they are just saved.
   */
  static async updateOverlay(project: ProjectDoc, input: UpdateOverlayInput): Promise<ProjectDoc> {
    if (project.status === "rendering") {
      throw new ConflictError("A render is already in progress", "render_in_progress");
    }
    if (input.fieldValues !== undefined) {
      const template = await Manager.templateOf(project);
      checkFieldValues(template, input.fieldValues);
      for (const field of template.fieldSchema) {
        const before = project.fieldValues.get(field.key) ?? "";
        const after = input.fieldValues[field.key] ?? "";
        if (field.kind === "diegetic" && before !== after) {
          throw new ConflictError(
            `"${field.label}" is part of the video; changing it needs a render`,
            "diegetic_change"
          );
        }
      }
      await Repo.setFieldValues(project._id, input.fieldValues);
    }
    const updated = await Repo.setOverlay(project._id, input.overlayConfig);
    if (updated === null) throw new NotFoundError("Project not found", "project_not_found");
    if (updated.masterKey == null) return updated;
    await RenderJobManager.createReExportJob(updated);
    return (await Repo.findById(updated._id)) ?? updated;
  }

  static async latestStatus(project: ProjectDoc): Promise<RenderJobStatusResponse> {
    const job = await RenderJobRepo.findLatestByProject(project._id);
    if (job === null) throw new NotFoundError("Nothing rendered yet", "no_render_yet");
    return RenderJobManager.toStatusResponse(job);
  }

  static async downloadUrl(project: ProjectDoc): Promise<string> {
    if (project.exportKey == null) {
      throw new NotFoundError("The video is not ready yet", "export_not_ready");
    }
    return getStorage().signedGetUrl(project.exportKey, DOWNLOAD_URL_TTL_SECONDS);
  }

  /** Files stay in storage for now; the deletion policy is an open item. */
  static async remove(project: ProjectDoc): Promise<void> {
    if (project.status === "rendering") {
      throw new ConflictError("A render is in progress", "render_in_progress");
    }
    await Repo.delete(project._id);
  }

  /**
   * The share page's data. Gated on the files, not the status: a link is
   * permanent, and a re-render in flight or a failed redo must not take
   * down a video that was already sent to guests.
   */
  static async getPublic(shareSlug: string): Promise<PublicProjectResponse> {
    const project = await Repo.findByShareSlug(shareSlug);
    if (project === null || project.exportKey == null || project.posterKey == null) {
      throw new NotFoundError("Video not found", "project_not_found");
    }
    const template = await Manager.templateOf(project);
    const storage = getStorage();
    return {
      shareSlug: project.shareSlug,
      templateTitle: template.title,
      line1: project.overlayConfig?.line1 ?? "",
      line2: project.overlayConfig?.line2 ?? "",
      posterUrl: await storage.signedGetUrl(project.posterKey, SHARE_URL_TTL_SECONDS),
      videoUrl: await storage.signedGetUrl(project.exportKey, SHARE_URL_TTL_SECONDS),
      createdAt: project.createdAt.toISOString(),
    };
  }

  static toResponse(project: ProjectDoc): ProjectResponse {
    return {
      _id: project._id.toString(),
      userId: project.userId.toString(),
      templateId: project.templateId.toString(),
      templateVersion: project.templateVersion,
      characterIds: project.characterIds.map((id) => id.toString()),
      fieldValues: Object.fromEntries(project.fieldValues),
      overlayConfig: project.overlayConfig
        ? {
            line1: project.overlayConfig.line1,
            line2: project.overlayConfig.line2,
            font: project.overlayConfig.font,
            color: project.overlayConfig.color,
            position: project.overlayConfig.position,
            fadeInAt: project.overlayConfig.fadeInAt,
          }
        : null,
      posterKey: project.posterKey ?? null,
      shareSlug: project.shareSlug,
      status: project.status,
      failureCode: project.failureCode ?? null,
      createdAt: project.createdAt.toISOString(),
      updatedAt: project.updatedAt.toISOString(),
    };
  }

  private static async templateOf(project: ProjectDoc): Promise<TemplateDoc> {
    const template = await TemplateRepo.findById(project.templateId);
    if (template === null) throw new NotFoundError("Template not found", "template_not_found");
    return template;
  }
}

/** Required and length rules from the template's `fieldSchema`. Unknown keys are ignored. */
function checkFieldValues(template: TemplateDoc, fieldValues: Record<string, string>): void {
  for (const field of template.fieldSchema) {
    const value = fieldValues[field.key];
    if (field.required && !value) {
      throw new BadRequestError(`Field "${field.key}" is required`, "field_required");
    }
    if (value !== undefined && value.length > field.maxLength) {
      throw new BadRequestError(`Field "${field.key}" is too long`, "field_too_long");
    }
  }
}

/**
 * Readable plus random: two people called Noam collide, and without the
 * suffix anyone could guess strangers' links from common names.
 */
function shareSlugFor(name: string): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "video";
  return `${base}-${randomBytes(3).toString("hex")}`;
}
