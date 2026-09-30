import { renderJobKindSchema, renderJobStatusSchema } from "@creator/shared";
import type { Types } from "mongoose";
import { NotFoundError } from "../utils/customErrors.js";
import { RenderJob } from "./model.js";
import type {
  FailureCode,
  JobTotals,
  NewRenderJob,
  RenderJobDoc,
  RenderJobStatus,
} from "./types.js";

type TerminalFailure = Extract<RenderJobStatus, "failed" | "nsfw" | "canceled">;

const { queued, processing, completed } = renderJobStatusSchema.enum;
const ACTIVE = [queued, processing];

/**
 * Jobs have no public routes, so lookups here are by id alone: the caller is
 * a worker, and the job itself carries `userId`. Status changes are
 * conditional on the job still being active, so a late duplicate can't
 * overwrite a job that already finished.
 */
export class Repo {
  static findById(id: Types.ObjectId): Promise<RenderJobDoc> {
    return RenderJob.findById(id)
      .orFail(() => new NotFoundError("Render job not found", "render_job_not_found"))
      .exec();
  }

  static create(newJob: NewRenderJob): Promise<RenderJobDoc> {
    return RenderJob.create(newJob);
  }

  static markProcessing(id: Types.ObjectId): Promise<RenderJobDoc | null> {
    return RenderJob.findOneAndUpdate(
      { _id: id, status: queued },
      { status: processing, startedAt: new Date() },
      { returnDocument: "after" }
    ).exec();
  }

  static markCompleted(id: Types.ObjectId, totals: JobTotals): Promise<RenderJobDoc | null> {
    return RenderJob.findOneAndUpdate(
      { _id: id, status: { $in: ACTIVE } },
      { ...totals, status: completed, finishedAt: new Date() },
      { returnDocument: "after" }
    ).exec();
  }

  static markFailed(
    id: Types.ObjectId,
    status: TerminalFailure,
    failureCode: FailureCode,
    failureDetail: string | null
  ): Promise<RenderJobDoc | null> {
    return RenderJob.findOneAndUpdate(
      { _id: id, status: { $in: ACTIVE } },
      { status, failureCode, failureDetail, finishedAt: new Date() },
      { returnDocument: "after" }
    ).exec();
  }

  static listByProject(projectId: Types.ObjectId): Promise<RenderJobDoc[]> {
    return RenderJob.find({ projectId }).sort({ createdAt: -1 }).exec();
  }

  /** Jobs the reconciler checks for a lost queue entry. */
  static listActiveBefore(before: Date): Promise<RenderJobDoc[]> {
    return RenderJob.find({ status: { $in: ACTIVE }, createdAt: { $lte: before } }).exec();
  }

  static async hasActiveRenderJob(projectId: Types.ObjectId): Promise<boolean> {
    const job = await RenderJob.exists({ projectId, status: { $in: ACTIVE } });
    return job !== null;
  }

  static async hasActiveSheetJob(characterId: Types.ObjectId): Promise<boolean> {
    const job = await RenderJob.exists({
      characterId,
      kind: renderJobKindSchema.enum.sheet,
      status: { $in: ACTIVE },
    });
    return job !== null;
  }
}
