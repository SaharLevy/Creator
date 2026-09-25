import type { Types } from "mongoose";
import { RenderStep } from "./model.js";
import type { RenderStepData, RenderStepDoc } from "./types.js";

export class Repo {
  static createMany(
    steps: Array<Pick<RenderStepData, "jobId" | "stepIndex" | "type">>
  ): Promise<RenderStepDoc[]> {
    return RenderStep.insertMany(steps);
  }

  static findById(id: string | Types.ObjectId): Promise<RenderStepDoc | null> {
    return RenderStep.findById(id).exec();
  }

  static listByJob(jobId: string | Types.ObjectId): Promise<RenderStepDoc[]> {
    return RenderStep.find({ jobId }).sort({ stepIndex: 1 }).exec();
  }

  static findByVendorRequestId(vendorRequestId: string): Promise<RenderStepDoc | null> {
    return RenderStep.findOne({ vendorRequestId }).exec();
  }

  static markSubmitted(
    id: string | Types.ObjectId,
    fields: {
      model: string;
      vendorRequestId: string;
      prompt: string | null;
      estimatedCostUsd: number | null;
    }
  ): Promise<RenderStepDoc | null> {
    return RenderStep.findByIdAndUpdate(
      id,
      { ...fields, status: "submitted", submittedAt: new Date() },
      { returnDocument: "after" }
    ).exec();
  }

  static markCompleted(
    id: string | Types.ObjectId,
    fields: {
      artifactKey: string | null;
      actualPrompt?: string | null;
      billableUnits?: number | null;
    }
  ): Promise<RenderStepDoc | null> {
    return RenderStep.findByIdAndUpdate(
      id,
      { ...fields, status: "completed", finishedAt: new Date() },
      { returnDocument: "after" }
    ).exec();
  }

  static markFailed(id: string | Types.ObjectId, error: string): Promise<RenderStepDoc | null> {
    return RenderStep.findByIdAndUpdate(
      id,
      { status: "failed", error, finishedAt: new Date() },
      { returnDocument: "after" }
    ).exec();
  }

  /** Steps the reconciler polls: submitted to the vendor, no webhook yet. */
  static listSubmittedSince(before: Date): Promise<RenderStepDoc[]> {
    return RenderStep.find({ status: "submitted", submittedAt: { $lte: before } }).exec();
  }
}
