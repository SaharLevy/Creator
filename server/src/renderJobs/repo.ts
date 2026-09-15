import type { Types } from "mongoose";
import { RenderJob } from "./model.js";
import type { FailureCode, RenderJobData, RenderJobDoc, RenderJobStatus } from "./types.js";

type CreateJob = Omit<RenderJobData, "createdAt" | "updatedAt" | "startedAt" | "finishedAt">;
type TerminalFailure = Extract<RenderJobStatus, "failed" | "nsfw" | "canceled">;

export class Repo {
  static findById(id: string | Types.ObjectId): Promise<RenderJobDoc | null> {
    return RenderJob.findById(id).exec();
  }

  static create(data: CreateJob): Promise<RenderJobDoc> {
    return RenderJob.create(data);
  }

  static markProcessing(id: string | Types.ObjectId): Promise<RenderJobDoc | null> {
    return RenderJob.findByIdAndUpdate(
      id,
      { status: "processing", startedAt: new Date() },
      { returnDocument: "after" }
    ).exec();
  }

  static markCompleted(
    id: string | Types.ObjectId,
    billableUnits: number | null
  ): Promise<RenderJobDoc | null> {
    return RenderJob.findByIdAndUpdate(
      id,
      { status: "completed", finishedAt: new Date(), billableUnits },
      { returnDocument: "after" }
    ).exec();
  }

  static markFailed(
    id: string | Types.ObjectId,
    status: TerminalFailure,
    failureCode: FailureCode,
    failureDetail: string | null
  ): Promise<RenderJobDoc | null> {
    return RenderJob.findByIdAndUpdate(
      id,
      { status, failureCode, failureDetail, finishedAt: new Date() },
      { returnDocument: "after" }
    ).exec();
  }

  /** The stuck-job sweeper's query: still processing, started before `before`. */
  static listProcessingSince(before: Date): Promise<RenderJobDoc[]> {
    return RenderJob.find({ status: "processing", startedAt: { $lte: before } }).exec();
  }

  static listByProject(projectId: string | Types.ObjectId): Promise<RenderJobDoc[]> {
    return RenderJob.find({ projectId }).sort({ createdAt: -1 }).exec();
  }

  static findLatestByProject(projectId: string | Types.ObjectId): Promise<RenderJobDoc | null> {
    return RenderJob.findOne({ projectId }).sort({ createdAt: -1 }).exec();
  }
}
