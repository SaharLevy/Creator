import { randomBytes } from "node:crypto";
import { Types } from "mongoose";
import { Repo as CharacterRepo } from "../characters/repo.js";
import { Manager as RenderJobManager } from "../renderJobs/manager.js";
import type { RenderJobDoc } from "../renderJobs/types.js";
import { Repo as TemplateRepo } from "../templates/repo.js";
import { BadRequestError, ConflictError, NotFoundError } from "../utils/customErrors.js";
import { Repo } from "./repo.js";
import type { ProjectDoc } from "./types.js";

export interface CreateProjectInput {
  templateId: string;
  characterIds: string[];
  fieldValues: Record<string, string>;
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
    if (template === null || template.status === "retired") {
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

    for (const field of template.fieldSchema) {
      const value = input.fieldValues[field.key];
      if (field.required && !value) {
        throw new BadRequestError(`Field "${field.key}" is required`, "field_required");
      }
      if (value !== undefined && value.length > field.maxLength) {
        throw new BadRequestError(`Field "${field.key}" is too long`, "field_too_long");
      }
    }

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

  /** The paid button. One job in flight per project. */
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
