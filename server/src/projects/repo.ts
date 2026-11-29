import {
  errorCodeSchema,
  type FailureCode,
  failureCodeSchema,
  projectStatusSchema,
} from "@creator/shared";
import type { Types } from "mongoose";
import { NotFoundError } from "../utils/customErrors.js";
import type { PaginationQuery } from "../utils/validators.js";
import { Project } from "./model.js";
import type {
  FieldValues,
  MadeWith,
  NewProject,
  ProjectDoc,
  ProjectOutputs,
  RequestRenderBody,
  SettledStatus,
  UpdateOverlayBody,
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
   * render is already running, or one finished and changed the master the
   * manager read. New answers and look are saved in the same write, so they
   * are stored only if this render is the one that starts. With no video
   * yet they are the draft's answers; with one, they wait in `pending`
   * until the new video replaces it. `jobId` is the job about to be made.
   */
  static claimForRender(
    id: Types.ObjectId,
    userId: Types.ObjectId,
    masterKey: string | null,
    jobId: Types.ObjectId,
    { fieldValues, overlayConfig }: RequestRenderBody
  ): Promise<ProjectDoc | null> {
    const answers = {
      ...(fieldValues && { fieldValues }),
      ...(overlayConfig && { overlayConfig }),
    };
    return Project.findOneAndUpdate(
      { _id: id, userId, masterKey, status: { $ne: projectStatusSchema.enum.rendering } },
      {
        status: projectStatusSchema.enum.rendering,
        failureCode: null,
        activeJobId: jobId,
        ...(masterKey ? { pending: answers } : answers),
      },
      { returnDocument: "after" }
    ).exec();
  }

  /**
   * A draft's overlay: nothing to redraw yet, so it is only saved. `null`
   * means a render claimed the project, or finished one, after the manager's
   * check.
   */
  static updateOverlay(
    id: Types.ObjectId,
    userId: Types.ObjectId,
    { overlayConfig, fieldValues }: UpdateOverlayBody
  ): Promise<ProjectDoc | null> {
    return Project.findOneAndUpdate(
      {
        _id: id,
        userId,
        masterKey: null,
        status: { $ne: projectStatusSchema.enum.rendering },
      },
      { overlayConfig, ...(fieldValues && { fieldValues }) },
      { returnDocument: "after" }
    ).exec();
  }

  /**
   * Moves the project to `rendering` for the redraw, with the new overlay
   * waiting in `pending`, in one write. Only over the master the manager
   * checked the answers against: a render that finished in between wrote a
   * new one, and its answers must not be overwritten. `null` means that, or
   * a render running. `jobId` is the re-export job about to be made.
   */
  static claimForOverlay(
    id: Types.ObjectId,
    userId: Types.ObjectId,
    masterKey: string,
    jobId: Types.ObjectId,
    { overlayConfig, fieldValues }: UpdateOverlayBody
  ): Promise<ProjectDoc | null> {
    return Project.findOneAndUpdate(
      { _id: id, userId, masterKey, status: { $ne: projectStatusSchema.enum.rendering } },
      {
        pending: { overlayConfig, ...(fieldValues && { fieldValues }) },
        status: projectStatusSchema.enum.rendering,
        failureCode: null,
        activeJobId: jobId,
      },
      { returnDocument: "after" }
    ).exec();
  }

  /**
   * With the claims, the only writers of the denormalised `status`.
   * Everything the job lifecycle needs to reflect on the project goes
   * through here. It never sets `rendering`, so it drops any `pending`
   * change: a failed job's answers never reach the project, and a finished
   * one's were already moved in by `setOutputs`.
   */
  static setStatus(
    id: Types.ObjectId,
    status: SettledStatus,
    failureCode: FailureCode | null = null
  ): Promise<ProjectDoc | null> {
    return Project.findByIdAndUpdate(
      id,
      { status, failureCode, pending: null },
      { returnDocument: "after" }
    ).exec();
  }

  /**
   * The new files and the answers they were drawn with, in one write, so
   * they never disagree. Only for the job that holds the claim: a slow
   * worker whose job was already finished by a re-collect must not wipe the
   * `pending` of a render or redraw claimed since. `null` means that.
   * Returns the project as it was, so the caller can delete the files it
   * replaced.
   */
  static setOutputs(
    id: Types.ObjectId,
    jobId: Types.ObjectId,
    outputs: ProjectOutputs,
    { fieldValues, overlayConfig }: MadeWith
  ): Promise<ProjectDoc | null> {
    return Project.findOneAndUpdate(
      { _id: id, activeJobId: jobId, status: projectStatusSchema.enum.rendering },
      { ...outputs, fieldValues, overlayConfig, pending: null },
      { returnDocument: "before" }
    ).exec();
  }

  /**
   * Only if it is still `rendering`: a job that finished between the sweep's
   * check and this write keeps its outcome. A `pending` change is dropped,
   * as in `setStatus`.
   */
  static failOrphan(id: Types.ObjectId): Promise<ProjectDoc | null> {
    return Project.findOneAndUpdate(
      { _id: id, status: projectStatusSchema.enum.rendering },
      {
        status: projectStatusSchema.enum.failed,
        failureCode: failureCodeSchema.enum.stalled,
        pending: null,
      },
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
