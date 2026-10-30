import { toIdString } from "../utils/ids.js";
import type { PaginationQuery } from "../utils/validators.js";
import { Repo } from "./repo.js";
import type { TemplateDoc, TemplateResponse } from "./types.js";

export class Manager {
  static async listLive(page: PaginationQuery): Promise<TemplateResponse[]> {
    const templates = await Repo.listLive(page);
    return templates.map(Manager.toResponse);
  }

  static async findLiveBySlug(slug: string): Promise<TemplateResponse> {
    return Manager.toResponse(await Repo.findLiveBySlug(slug));
  }

  /**
   * `pipeline` and `sourceVideoKey` never leave the server: the prompts are
   * the product and the footage is the template. Stripped here, not in the
   * router, so every caller gets the same treatment.
   */
  static toResponse(template: TemplateDoc): TemplateResponse {
    return {
      _id: toIdString(template._id),
      slug: template.slug,
      title: template.title,
      version: template.version,
      occasions: [...template.occasions],
      previewKey: template.previewKey,
      status: template.status,
      costCredits: template.costCredits,
      durationSeconds: template.durationSeconds,
      resolution: template.resolution,
      fieldSchema: template.fieldSchema.map((f) => ({
        key: f.key,
        label: f.label,
        kind: f.kind,
        inputType: f.inputType,
        maxLength: f.maxLength,
        required: f.required,
      })),
      createdAt: template.createdAt.toISOString(),
    };
  }
}
