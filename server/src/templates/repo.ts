import { errorCodeSchema, templateStatusSchema } from "@creator/shared";
import type { Types } from "mongoose";
import { NotFoundError } from "../utils/customErrors.js";
import type { PaginationQuery } from "../utils/validators.js";
import { Template } from "./model.js";
import type { NewTemplate, TemplateDoc } from "./types.js";

/** Templates are public, so there is no owner to scope by. */
export class Repo {
  static findById(id: Types.ObjectId): Promise<TemplateDoc> {
    return Template.findById(id)
      .orFail(() => new NotFoundError(errorCodeSchema.enum.template_not_found))
      .exec();
  }

  static findLiveBySlug(slug: string): Promise<TemplateDoc> {
    return Template.findOne({ slug, status: templateStatusSchema.enum.live })
      .orFail(() => new NotFoundError(errorCodeSchema.enum.template_not_found))
      .exec();
  }

  /**
   * The home hero. A featured template that isn't live, or has no hero
   * image, is treated as no hero: the model only checks `heroImageKey` on
   * save, and the flag is usually flipped by hand in Compass.
   */
  static findFeatured(): Promise<TemplateDoc> {
    return Template.findOne({
      featured: true,
      status: templateStatusSchema.enum.live,
      heroImageKey: { $type: "string" },
    })
      .orFail(() => new NotFoundError(errorCodeSchema.enum.template_not_found))
      .exec();
  }

  static listLive({ page, limit }: PaginationQuery): Promise<TemplateDoc[]> {
    return Template.find({ status: templateStatusSchema.enum.live })
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .exec();
  }

  static create(newTemplate: NewTemplate): Promise<TemplateDoc> {
    return Template.create(newTemplate);
  }
}
