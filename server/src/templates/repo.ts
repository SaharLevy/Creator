import type { Types } from "mongoose";
import { Template } from "./model.js";
import type { TemplateData, TemplateDoc } from "./types.js";

export class Repo {
  static findById(id: string | Types.ObjectId): Promise<TemplateDoc | null> {
    return Template.findById(id).exec();
  }

  static findBySlug(slug: string): Promise<TemplateDoc | null> {
    return Template.findOne({ slug }).exec();
  }

  static listLive(): Promise<TemplateDoc[]> {
    return Template.find({ status: "live" }).sort({ createdAt: -1 }).exec();
  }

  static create(data: Omit<TemplateData, "createdAt" | "updatedAt">): Promise<TemplateDoc> {
    return Template.create(data);
  }
}
