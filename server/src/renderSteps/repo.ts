import { errorCodeSchema } from "@creator/shared";
import type { Types } from "mongoose";
import { NotFoundError } from "../utils/customErrors.js";
import { RenderStep, renderStepStatusSchema } from "./model.js";
import type {
  CompletedFields,
  NewRenderStep,
  RenderStepDoc,
  RenderStepStatus,
  SubmittedFields,
} from "./types.js";

/**
 * Every status change is a conditional update on the status it leaves, so
 * two workers holding the same step cannot both move it. A `null` from a
 * `claim…` method means another worker got there first; the caller stops.
 */
export class Repo {
  static createMany(newSteps: NewRenderStep[]): Promise<RenderStepDoc[]> {
    return RenderStep.insertMany(newSteps);
  }

  static findById(id: Types.ObjectId): Promise<RenderStepDoc> {
    return RenderStep.findById(id)
      .orFail(() => new NotFoundError(errorCodeSchema.enum.render_step_not_found))
      .exec();
  }

  static listByJob(jobId: Types.ObjectId): Promise<RenderStepDoc[]> {
    return RenderStep.find({ jobId }).sort({ stepIndex: 1 }).exec();
  }

  /** `null` is normal: a webhook can name a request we never made. */
  static findByVendorRequestId(vendorRequestId: string): Promise<RenderStepDoc | null> {
    return RenderStep.findOne({ vendorRequestId }).exec();
  }

  /** Taken before a paid vendor call. */
  static claimForSubmit(id: Types.ObjectId): Promise<RenderStepDoc | null> {
    return RenderStep.findOneAndUpdate(
      { _id: id, status: renderStepStatusSchema.enum.queued },
      { status: renderStepStatusSchema.enum.submitting, claimedAt: new Date() },
      { returnDocument: "after" }
    ).exec();
  }

  /** An ffmpeg step has no vendor; it is handed straight to finalize. */
  static handToFinalize(id: Types.ObjectId): Promise<RenderStepDoc | null> {
    return RenderStep.findOneAndUpdate(
      { _id: id, status: renderStepStatusSchema.enum.queued },
      { status: renderStepStatusSchema.enum.submitted, submittedAt: new Date() },
      { returnDocument: "after" }
    ).exec();
  }

  static markSubmitted(id: Types.ObjectId, fields: SubmittedFields): Promise<RenderStepDoc | null> {
    return RenderStep.findOneAndUpdate(
      { _id: id, status: renderStepStatusSchema.enum.submitting },
      { ...fields, status: renderStepStatusSchema.enum.submitted, submittedAt: new Date() },
      { returnDocument: "after" }
    ).exec();
  }

  static claimForCollect(id: Types.ObjectId): Promise<RenderStepDoc | null> {
    return RenderStep.findOneAndUpdate(
      { _id: id, status: renderStepStatusSchema.enum.submitted },
      { status: renderStepStatusSchema.enum.collecting, claimedAt: new Date() },
      { returnDocument: "after" }
    ).exec();
  }

  /** The vendor is not done yet, so the step goes back to waiting. */
  static releaseCollect(id: Types.ObjectId): Promise<RenderStepDoc | null> {
    return RenderStep.findOneAndUpdate(
      { _id: id, status: renderStepStatusSchema.enum.collecting },
      { status: renderStepStatusSchema.enum.submitted },
      { returnDocument: "after" }
    ).exec();
  }

  static markCompleted(id: Types.ObjectId, fields: CompletedFields): Promise<RenderStepDoc | null> {
    return RenderStep.findOneAndUpdate(
      { _id: id, status: renderStepStatusSchema.enum.collecting },
      { ...fields, status: renderStepStatusSchema.enum.completed, finishedAt: new Date() },
      { returnDocument: "after" }
    ).exec();
  }

  /**
   * `from` is the status the caller saw. If the step has moved since (a
   * worker claimed it in between), nothing is written and the caller gets
   * `null`, so it doesn't fail a step someone else is paying for.
   */
  static markFailed(
    id: Types.ObjectId,
    from: RenderStepStatus,
    error: string
  ): Promise<RenderStepDoc | null> {
    return RenderStep.findOneAndUpdate(
      { _id: id, status: from },
      { status: renderStepStatusSchema.enum.failed, error, finishedAt: new Date() },
      { returnDocument: "after" }
    ).exec();
  }

  /** Steps the reconciler polls: submitted to the vendor, no webhook yet. */
  static listSubmittedBefore(before: Date): Promise<RenderStepDoc[]> {
    return RenderStep.find({
      status: renderStepStatusSchema.enum.submitted,
      submittedAt: { $lte: before },
    }).exec();
  }

  /** Claims a crashed worker left behind. */
  static listClaimedBefore(
    status: Extract<RenderStepStatus, "submitting" | "collecting">,
    before: Date
  ): Promise<RenderStepDoc[]> {
    return RenderStep.find({ status, claimedAt: { $lte: before } }).exec();
  }
}
