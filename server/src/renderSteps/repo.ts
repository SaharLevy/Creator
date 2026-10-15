import { errorCodeSchema } from "@creator/shared";
import type { Types } from "mongoose";
import { NotFoundError } from "../utils/customErrors.js";
import { RenderStep, renderStepStatusSchema } from "./model.js";
import type {
  ClaimStatus,
  CompletedFields,
  NewRenderStep,
  RenderStepDoc,
  SeenStep,
  SubmittedFields,
} from "./types.js";

/**
 * Every status change is a conditional update on the status it leaves, so
 * two workers holding the same step cannot both move it. A `null` from a
 * `claim…` method means another worker got there first; the caller stops.
 * Writes by a worker that holds a collect claim also match the claim's
 * `claimedAt`: the reconciler can release a claim it thinks abandoned and a
 * second worker take it, and the first must then find nothing to write.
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
  static releaseCollect(claim: SeenStep): Promise<RenderStepDoc | null> {
    return RenderStep.findOneAndUpdate(
      {
        _id: claim._id,
        status: renderStepStatusSchema.enum.collecting,
        claimedAt: claim.claimedAt ?? null,
      },
      { status: renderStepStatusSchema.enum.submitted },
      { returnDocument: "after" }
    ).exec();
  }

  /**
   * The vendor reported the result done. Written once: a later collect of
   * the same step keeps the first time.
   */
  static markDelivered(claim: SeenStep): Promise<RenderStepDoc | null> {
    return RenderStep.findOneAndUpdate(
      {
        _id: claim._id,
        status: renderStepStatusSchema.enum.collecting,
        claimedAt: claim.claimedAt ?? null,
        deliveredAt: null,
      },
      { deliveredAt: new Date() },
      { returnDocument: "after" }
    ).exec();
  }

  /**
   * A collect that failed on our side, or whose worker died holding it.
   * Released like `releaseCollect`, and the failure counted, so the caller
   * can stop retrying once `collectFailures` runs out.
   */
  static releaseAfterFailure(claim: SeenStep): Promise<RenderStepDoc | null> {
    return RenderStep.findOneAndUpdate(
      {
        _id: claim._id,
        status: renderStepStatusSchema.enum.collecting,
        claimedAt: claim.claimedAt ?? null,
      },
      { status: renderStepStatusSchema.enum.submitted, $inc: { collectFailures: 1 } },
      { returnDocument: "after" }
    ).exec();
  }

  static markCompleted(claim: SeenStep, fields: CompletedFields): Promise<RenderStepDoc | null> {
    return RenderStep.findOneAndUpdate(
      {
        _id: claim._id,
        status: renderStepStatusSchema.enum.collecting,
        claimedAt: claim.claimedAt ?? null,
      },
      { ...fields, status: renderStepStatusSchema.enum.completed, finishedAt: new Date() },
      { returnDocument: "after" }
    ).exec();
  }

  /**
   * `seen` is the step as the caller last read or claimed it. If it has moved
   * since (a worker claimed it in between), nothing is written and the
   * caller gets `null`, so it doesn't fail a step someone else is paying for.
   */
  static markFailed(seen: SeenStep, error: string): Promise<RenderStepDoc | null> {
    return RenderStep.findOneAndUpdate(
      { _id: seen._id, status: seen.status, claimedAt: seen.claimedAt ?? null },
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
  static listClaimedBefore(status: ClaimStatus, before: Date): Promise<RenderStepDoc[]> {
    return RenderStep.find({ status, claimedAt: { $lte: before } }).exec();
  }
}
