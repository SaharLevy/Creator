import { errorCodeSchema, ledgerReasonSchema, renderJobStatusSchema } from "@creator/shared";
import type { Types } from "mongoose";
import { LedgerEntry } from "../creditLedger/model.js";
import { NotFoundError } from "../utils/customErrors.js";
import { RenderJob, SheetJob, VideoJob } from "./model.js";
import {
  activeStatusSchema,
  type FailureCode,
  type JobTotals,
  type NewSheetJob,
  type NewVideoJob,
  type RenderJobDoc,
  type SheetJobDoc,
  type TerminalFailure,
  terminalFailureSchema,
  type UnrefundedJob,
  type VideoJobDoc,
} from "./types.js";

/**
 * Jobs have no public routes, so lookups here are by id alone: the caller is
 * a worker, and the job itself carries `userId`. Status changes are
 * conditional on the job still being active, so a late duplicate can't
 * overwrite a job that already finished.
 *
 * Reads go through the base `RenderJob` model, which hydrates each document
 * as its own kind; the `<RenderJobDoc>` on each query tells TypeScript so.
 * Creates and kind-specific queries go through the kind's model, which sets
 * `kind`, filters on it, and keeps the kind's fields (the base model would
 * drop them in strict mode).
 */
export class Repo {
  static findById(id: Types.ObjectId): Promise<RenderJobDoc> {
    return RenderJob.findById<RenderJobDoc>(id)
      .orFail(() => new NotFoundError(errorCodeSchema.enum.render_job_not_found))
      .exec();
  }

  static createSheetJob(newJob: NewSheetJob): Promise<SheetJobDoc> {
    return SheetJob.create(newJob);
  }

  static createVideoJob(newJob: NewVideoJob): Promise<VideoJobDoc> {
    return VideoJob.create(newJob);
  }

  static markProcessing(id: Types.ObjectId): Promise<RenderJobDoc | null> {
    return RenderJob.findOneAndUpdate<RenderJobDoc>(
      { _id: id, status: renderJobStatusSchema.enum.queued },
      { status: renderJobStatusSchema.enum.processing, startedAt: new Date() },
      { returnDocument: "after" }
    ).exec();
  }

  static markCompleted(id: Types.ObjectId, totals: JobTotals): Promise<RenderJobDoc | null> {
    return RenderJob.findOneAndUpdate<RenderJobDoc>(
      { _id: id, status: { $in: activeStatusSchema.options } },
      { ...totals, status: renderJobStatusSchema.enum.completed, finishedAt: new Date() },
      { returnDocument: "after" }
    ).exec();
  }

  static markFailed(
    id: Types.ObjectId,
    status: TerminalFailure,
    failureCode: FailureCode,
    failureDetail: string | null
  ): Promise<RenderJobDoc | null> {
    return RenderJob.findOneAndUpdate<RenderJobDoc>(
      { _id: id, status: { $in: activeStatusSchema.options } },
      { status, failureCode, failureDetail, finishedAt: new Date() },
      { returnDocument: "after" }
    ).exec();
  }

  static listByProject(projectId: Types.ObjectId): Promise<VideoJobDoc[]> {
    return VideoJob.find({ projectId }).sort({ createdAt: -1 }).exec();
  }

  /**
   * The newest render of the user's project. Scoped by `userId` on the job,
   * so someone else's project is the same 404 as one never rendered.
   */
  static findLatestByProject(
    projectId: Types.ObjectId,
    userId: Types.ObjectId
  ): Promise<VideoJobDoc> {
    return VideoJob.findOne({ projectId, userId })
      .sort({ createdAt: -1 })
      .orFail(() => new NotFoundError(errorCodeSchema.enum.render_job_not_found))
      .exec();
  }

  /** Jobs the reconciler checks for a lost queue entry. */
  static listActiveBefore(before: Date): Promise<RenderJobDoc[]> {
    return RenderJob.find<RenderJobDoc>({
      status: { $in: activeStatusSchema.options },
      createdAt: { $lte: before },
    }).exec();
  }

  /**
   * Paid jobs that failed in the window and have no refund row: `failJob`
   * died between marking the job failed and refunding it. Uses the
   * `{ status, finishedAt }` index, then the ledger's `jobId` index.
   */
  static listUnrefundedFailures(from: Date, to: Date): Promise<UnrefundedJob[]> {
    return RenderJob.aggregate<UnrefundedJob>([
      {
        $match: {
          status: { $in: terminalFailureSchema.options },
          finishedAt: { $gte: from, $lte: to },
          creditsHeld: { $gt: 0 },
        },
      },
      {
        $lookup: {
          from: LedgerEntry.collection.collectionName,
          localField: "_id",
          foreignField: "jobId",
          as: "ledger",
        },
      },
      { $match: { "ledger.reason": { $ne: ledgerReasonSchema.enum.refund } } },
      { $project: { userId: 1, creditsHeld: 1 } },
    ]).exec();
  }

  static async hasActiveVideoJob(projectId: Types.ObjectId): Promise<boolean> {
    const job = await VideoJob.exists({ projectId, status: { $in: activeStatusSchema.options } });
    return job !== null;
  }

  static async hasActiveSheetJob(characterId: Types.ObjectId): Promise<boolean> {
    const job = await SheetJob.exists({ characterId, status: { $in: activeStatusSchema.options } });
    return job !== null;
  }
}
