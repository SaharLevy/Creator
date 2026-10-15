import { errorCodeSchema, templateStatusSchema } from "@creator/shared";
import type { Types } from "mongoose";
import { NotFoundError } from "../utils/customErrors.js";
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

  static listLive(): Promise<TemplateDoc[]> {
    return Template.find({ status: templateStatusSchema.enum.live }).sort({ createdAt: -1 }).exec();
  }

  static create(newTemplate: NewTemplate): Promise<TemplateDoc> {
    return Template.create(newTemplate);
  }
}
