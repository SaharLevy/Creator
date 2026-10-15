import { randomBytes } from "node:crypto";
import { characterStatusSchema, errorCodeSchema, templateStatusSchema } from "@creator/shared";
import type { Types } from "mongoose";
import { Repo as CharacterRepo } from "../characters/repo.js";
import type { CharacterDoc } from "../characters/types.js";
import { Manager as RenderJobManager } from "../renderJobs/manager.js";
import { Repo as RenderJobRepo } from "../renderJobs/repo.js";
import type { VideoJobDoc } from "../renderJobs/types.js";
import { Repo as TemplateRepo } from "../templates/repo.js";
import { BadRequestError, ConflictError, NotFoundError } from "../utils/customErrors.js";
import { isDuplicateKeyError } from "../utils/duplicateKey.js";
import type { PaginationQuery } from "../utils/validators.js";
import { Repo } from "./repo.js";
import type { CreateProjectInput, ProjectDoc } from "./types.js";

/** Long enough that a render claimed a second ago still has its job write in flight. */
export const ORPHAN_AFTER_MS = 5 * 60 * 1000;

/** 64 random bits make a collision near-impossible; a few tries make it certain we never 500 on one. */
const SHARE_SLUG_ATTEMPTS = 3;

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

    for (const field of template.fieldSchema) {
      const value = newProject.fieldValues[field.key];
      if (field.required && !value) {
        throw new BadRequestError(errorCodeSchema.enum.field_required, [`${field.key}: required`]);
      }
      if (value !== undefined && value.length > field.maxLength) {
        throw new BadRequestError(errorCodeSchema.enum.field_too_long, [
          `${field.key}: at most ${field.maxLength} characters`,
        ]);
      }
    }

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
   * The paid button. One job in flight per project, enforced by the claim:
   * a second click finds the project already `rendering`.
   */
  static async requestRender(id: Types.ObjectId, userId: Types.ObjectId): Promise<VideoJobDoc> {
    const project = await Repo.findById(id, userId);
    const characters = await CharacterRepo.findManyOwned(project.characterIds, userId);
    const notReady = characters.find(
      (c) => c.status !== characterStatusSchema.enum.ready || c.sheetKeys.length === 0
    );
    if (notReady) throw new ConflictError(errorCodeSchema.enum.character_not_ready);
    const claimed = await Repo.claimForRender(id, userId);
    if (!claimed) throw new ConflictError(errorCodeSchema.enum.render_in_progress);
    const ordered = claimed.characterIds.map(
      (characterId) => characters.find((c) => c._id.equals(characterId)) as CharacterDoc
    );
    return RenderJobManager.createVideoJob(claimed, ordered);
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
