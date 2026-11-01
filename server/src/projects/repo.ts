import {
  errorCodeSchema,
  type FailureCode,
  failureCodeSchema,
  type ProjectStatus,
  projectStatusSchema,
} from "@creator/shared";
import type { Types } from "mongoose";
import { NotFoundError } from "../utils/customErrors.js";
import type { PaginationQuery } from "../utils/validators.js";
import { Project } from "./model.js";
import type {
  FieldValues,
  NewProject,
  OverlayConfig,
  ProjectDoc,
  ProjectOutputs,
} from "./types.js";

export class Repo {
  /** Scoped to the owner; "not yours" and "doesn't exist" are the same answer. */
  static findById(id: Types.ObjectId, userId: Types.ObjectId): Promise<ProjectDoc> {
    return Project.findOne({ _id: id, userId })
      .orFail(() => new NotFoundError(errorCodeSchema.enum.project_not_found))
      .exec();
  }

  /** Worker-side, by the id a job carries. No user to scope by: the job was scoped when made. */
  static findForJob(projectId: Types.ObjectId): Promise<ProjectDoc> {
    return Project.findById(projectId)
      .orFail(() => new NotFoundError(errorCodeSchema.enum.project_not_found))
      .exec();
  }

  /** `null` is normal: share links get guessed and mistyped. */
  static findByShareSlug(shareSlug: string): Promise<ProjectDoc | null> {
    return Project.findOne({ shareSlug }).exec();
  }

  static listByUser(
    userId: Types.ObjectId,
    { page, limit }: PaginationQuery
  ): Promise<ProjectDoc[]> {
    return Project.find({ userId })
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .exec();
  }

  static create(newProject: NewProject): Promise<ProjectDoc> {
    return Project.create(newProject);
  }

  /**
   * Only while nothing is baked in: no master, and no render that could be
   * making one. `null` means a render claimed the project after the
   * manager's check.
   */
  static updateFieldValues(
    id: Types.ObjectId,
    userId: Types.ObjectId,
    fieldValues: FieldValues
  ): Promise<ProjectDoc | null> {
    return Project.findOneAndUpdate(
      {
        _id: id,
        userId,
        masterKey: null,
        status: { $ne: projectStatusSchema.enum.rendering },
      },
      { fieldValues },
      { returnDocument: "after" }
    ).exec();
  }

  /**
   * The first step of a delete: once the keys are gone, nothing serves the
   * files the delete is about to remove. Not while rendering; `null` means
   * one started.
   */
  static clearOutputs(id: Types.ObjectId, userId: Types.ObjectId): Promise<ProjectDoc | null> {
    return Project.findOneAndUpdate(
      { _id: id, userId, status: { $ne: projectStatusSchema.enum.rendering } },
      { masterKey: null, exportKey: null, posterKey: null },
      { returnDocument: "after" }
    ).exec();
  }

  /** Not while rendering, so a job never finishes into a deleted project. `null` means one started. */
  static deleteProject(id: Types.ObjectId, userId: Types.ObjectId): Promise<ProjectDoc | null> {
    return Project.findOneAndDelete({
      _id: id,
      userId,
      status: { $ne: projectStatusSchema.enum.rendering },
    }).exec();
  }

  /**
   * Moves the project to `rendering` only if it isn't already, in one write,
   * so two clicks on the paid button can't start two jobs. `null` means a
   * render is already running.
   */
  static claimForRender(id: Types.ObjectId, userId: Types.ObjectId): Promise<ProjectDoc | null> {
    return Project.findOneAndUpdate(
      { _id: id, userId, status: { $ne: projectStatusSchema.enum.rendering } },
      { status: projectStatusSchema.enum.rendering, failureCode: null },
      { returnDocument: "after" }
    ).exec();
  }

  /**
   * With `claimForRender`, the only writers of the denormalised `status`.
   * Everything the job lifecycle needs to reflect on the project goes
   * through here.
   */
  static setStatus(
    id: Types.ObjectId,
    status: ProjectStatus,
    failureCode: FailureCode | null = null
  ): Promise<ProjectDoc | null> {
    return Project.findByIdAndUpdate(
      id,
      { status, failureCode },
      { returnDocument: "after" }
    ).exec();
  }

  static setOutputs(id: Types.ObjectId, outputs: ProjectOutputs): Promise<ProjectDoc | null> {
    return Project.findByIdAndUpdate(id, outputs, { returnDocument: "after" }).exec();
  }

  static setOverlay(id: Types.ObjectId, overlayConfig: OverlayConfig): Promise<ProjectDoc | null> {
    return Project.findByIdAndUpdate(id, { overlayConfig }, { returnDocument: "after" }).exec();
  }

  /**
   * Only if it is still `rendering`: a job that finished between the sweep's
   * check and this write keeps its outcome.
   */
  static failOrphan(id: Types.ObjectId): Promise<ProjectDoc | null> {
    return Project.findOneAndUpdate(
      { _id: id, status: projectStatusSchema.enum.rendering },
      { status: projectStatusSchema.enum.failed, failureCode: failureCodeSchema.enum.stalled },
      { returnDocument: "after" }
    ).exec();
  }

  /** Rendering projects the orphan sweep checks for a live job. */
  static listRenderingBefore(before: Date): Promise<ProjectDoc[]> {
    return Project.find({
      status: projectStatusSchema.enum.rendering,
      updatedAt: { $lte: before },
    }).exec();
  }
}
