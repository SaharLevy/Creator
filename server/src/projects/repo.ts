import type { FailureCode, ProjectStatus } from "@creator/shared";
import type { Types } from "mongoose";
import { Project } from "./model.js";
import type { ProjectData, ProjectDoc } from "./types.js";

type CreateProject = Omit<
  ProjectData,
  "createdAt" | "updatedAt" | "masterKey" | "exportKey" | "posterKey" | "status" | "failureCode"
>;

export class Repo {
  static findById(id: string | Types.ObjectId): Promise<ProjectDoc | null> {
    return Project.findById(id).exec();
  }

  static findByShareSlug(shareSlug: string): Promise<ProjectDoc | null> {
    return Project.findOne({ shareSlug }).exec();
  }

  static listByUser(userId: string | Types.ObjectId): Promise<ProjectDoc[]> {
    return Project.find({ userId }).sort({ createdAt: -1 }).exec();
  }

  static create(data: CreateProject): Promise<ProjectDoc> {
    return Project.create(data);
  }

  /**
   * The one writer of the denormalised `status`. Everything the job
   * lifecycle needs to reflect on the project goes through here.
   */
  static setStatus(
    id: string | Types.ObjectId,
    status: ProjectStatus,
    failureCode: FailureCode | null = null
  ): Promise<ProjectDoc | null> {
    return Project.findByIdAndUpdate(
      id,
      { status, failureCode },
      { returnDocument: "after" }
    ).exec();
  }

  static setOutputs(
    id: string | Types.ObjectId,
    keys: { masterKey?: string; exportKey?: string; posterKey?: string }
  ): Promise<ProjectDoc | null> {
    return Project.findByIdAndUpdate(id, keys, { returnDocument: "after" }).exec();
  }

  static setOverlay(
    id: string | Types.ObjectId,
    overlayConfig: ProjectData["overlayConfig"]
  ): Promise<ProjectDoc | null> {
    return Project.findByIdAndUpdate(id, { overlayConfig }, { returnDocument: "after" }).exec();
  }

  static setFieldValues(
    id: string | Types.ObjectId,
    fieldValues: Record<string, string>
  ): Promise<ProjectDoc | null> {
    return Project.findByIdAndUpdate(id, { fieldValues }, { returnDocument: "after" }).exec();
  }

  static async delete(id: string | Types.ObjectId): Promise<void> {
    await Project.deleteOne({ _id: id }).exec();
  }
}
