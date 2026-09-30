import { randomBytes } from "node:crypto";
import {
  characterStatusSchema,
  failureCodeSchema,
  projectStatusSchema,
  templateStatusSchema,
} from "@creator/shared";
import type { Types } from "mongoose";
import { Repo as CharacterRepo } from "../characters/repo.js";
import type { CharacterDoc } from "../characters/types.js";
import { Manager as RenderJobManager } from "../renderJobs/manager.js";
import { Repo as RenderJobRepo } from "../renderJobs/repo.js";
import type { RenderJobDoc } from "../renderJobs/types.js";
import { Repo as TemplateRepo } from "../templates/repo.js";
import { BadRequestError, ConflictError, NotFoundError } from "../utils/customErrors.js";
import type { PaginationQuery } from "../utils/validators.js";
import { Repo } from "./repo.js";
import type { CreateProjectInput, ProjectDoc } from "./types.js";

/** Long enough that a render claimed a second ago still has its job write in flight. */
export const ORPHAN_AFTER_MS = 5 * 60 * 1000;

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
      throw new NotFoundError("Template not found", "template_not_found");
    }
    await CharacterRepo.findManyOwned(newProject.characterIds, userId);

    for (const field of template.fieldSchema) {
      const value = newProject.fieldValues[field.key];
      if (field.required && !value) {
        throw new BadRequestError(`Field "${field.key}" is required`, "field_required");
      }
      if (value !== undefined && value.length > field.maxLength) {
        throw new BadRequestError(`Field "${field.key}" is too long`, "field_too_long");
      }
    }

    return Repo.create({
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
      shareSlug: shareSlugFor(newProject.fieldValues.name ?? template.slug),
    });
  }

  /**
   * The paid button. One job in flight per project, enforced by the claim:
   * a second click finds the project already `rendering`.
   */
  static async requestRender(id: Types.ObjectId, userId: Types.ObjectId): Promise<RenderJobDoc> {
    const project = await Repo.findById(id, userId);
    const characters = await CharacterRepo.findManyOwned(project.characterIds, userId);
    const notReady = characters.find(
      (c) => c.status !== characterStatusSchema.enum.ready || c.sheetKeys.length === 0
    );
    if (notReady !== undefined) {
      throw new ConflictError("A character's sheet is not ready", "character_not_ready");
    }
    const claimed = await Repo.claimForRender(id, userId);
    if (claimed === null) {
      throw new ConflictError("A render is already in progress", "render_in_progress");
    }
    const ordered = claimed.characterIds.map(
      (characterId) => characters.find((c) => c._id.equals(characterId)) as CharacterDoc
    );
    return RenderJobManager.createRenderJob(claimed, ordered);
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
      if (await RenderJobRepo.hasActiveRenderJob(project._id)) continue;
      await Repo.setStatus(
        project._id,
        projectStatusSchema.enum.failed,
        failureCodeSchema.enum.stalled
      );
      failed += 1;
    }
    return failed;
  }
}

/**
 * Readable plus random: two people called Noam collide, and without the
 * suffix anyone could guess strangers' links from common names. Six bytes,
 * so guessing even one common name's links is out of reach.
 */
function shareSlugFor(name: string): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "video";
  return `${base}-${randomBytes(6).toString("hex")}`;
}
