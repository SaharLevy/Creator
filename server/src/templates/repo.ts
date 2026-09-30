import { templateStatusSchema } from "@creator/shared";
import type { Types } from "mongoose";
import { NotFoundError } from "../utils/customErrors.js";
import { Template } from "./model.js";
import type { NewTemplate, TemplateDoc } from "./types.js";

const notFound = () => new NotFoundError("Template not found", "template_not_found");

/** Templates are public, so there is no owner to scope by. */
export class Repo {
  static findById(id: Types.ObjectId): Promise<TemplateDoc> {
    return Template.findById(id).orFail(notFound).exec();
  }

  static findLiveBySlug(slug: string): Promise<TemplateDoc> {
    return Template.findOne({ slug, status: templateStatusSchema.enum.live })
      .orFail(notFound)
      .exec();
  }

  static listLive(): Promise<TemplateDoc[]> {
    return Template.find({ status: templateStatusSchema.enum.live }).sort({ createdAt: -1 }).exec();
  }

  static create(newTemplate: NewTemplate): Promise<TemplateDoc> {
    return Template.create(newTemplate);
  }
}
