import { errorCodeSchema, renderJobStatusSchema } from "@creator/shared";
import type { Types } from "mongoose";
import { NotFoundError } from "../utils/customErrors.js";
import { RenderJob, SheetJob, VideoJob } from "./model.js";
import type {
  FailureCode,
  JobTotals,
  NewSheetJob,
  NewVideoJob,
  RenderJobDoc,
  RenderJobStatus,
  SheetJobDoc,
  VideoJobDoc,
} from "./types.js";

type TerminalFailure = Extract<RenderJobStatus, "failed" | "nsfw" | "canceled">;

const ACTIVE = [renderJobStatusSchema.enum.queued, renderJobStatusSchema.enum.processing];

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
      { _id: id, status: { $in: ACTIVE } },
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
      { _id: id, status: { $in: ACTIVE } },
      { status, failureCode, failureDetail, finishedAt: new Date() },
      { returnDocument: "after" }
    ).exec();
  }

  static listByProject(projectId: Types.ObjectId): Promise<VideoJobDoc[]> {
    return VideoJob.find({ projectId }).sort({ createdAt: -1 }).exec();
  }

  /** Jobs the reconciler checks for a lost queue entry. */
  static listActiveBefore(before: Date): Promise<RenderJobDoc[]> {
    return RenderJob.find<RenderJobDoc>({
      status: { $in: ACTIVE },
      createdAt: { $lte: before },
    }).exec();
  }

  static async hasActiveVideoJob(projectId: Types.ObjectId): Promise<boolean> {
    const job = await VideoJob.exists({ projectId, status: { $in: ACTIVE } });
    return job !== null;
  }

  static async hasActiveSheetJob(characterId: Types.ObjectId): Promise<boolean> {
    const job = await SheetJob.exists({ characterId, status: { $in: ACTIVE } });
    return job !== null;
  }
}
