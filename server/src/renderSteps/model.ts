import { model, Schema } from "mongoose";
import { z } from "zod";

/**
 * Server-only: the pipeline never reaches the client. `edit` and `ffmpeg`
 * are what a template's pipeline is made of; `sheet` exists only on a
 * character's sheet job.
 */
export const renderStepTypeSchema = z.enum(["edit", "ffmpeg", "sheet"]);
export const pipelineStepTypeSchema = renderStepTypeSchema.exclude(["sheet"]);

/**
 * `submitting` and `collecting` are claims. A worker moves a step into one
 * with a conditional update before doing paid or slow work, so a duplicate
 * queue entry finds the claim taken and does nothing. A step stuck in
 * `submitting` is failed, never resubmitted: the vendor may already have it,
 * and a second submit is a second charge. One stuck in `collecting` goes
 * back to `submitted`, because collecting again is free.
 */
export const renderStepStatusSchema = z.enum([
  "queued",
  "submitting",
  "submitted",
  "collecting",
  "completed",
  "failed",
]);
export const claimStatusSchema = renderStepStatusSchema.extract(["submitting", "collecting"]);

/**
 * One row per pipeline step of a job. It exists so the webhook has somewhere
 * to land — a delivery carries a vendor request id and nothing else, and
 * `vendorRequestId` is how it finds what finished — and so a retry can
 * resume at the lowest unfinished index instead of re-paying for a step
 * that succeeded. `actualPrompt` is the vendor's rewrite of the prompt,
 * when it reports one; read it before blaming the model.
 * `estimatedCostUsd` is the vendor's estimate at submit. `vendorRequestId`
 * has no default on purpose: the sparse unique index skips a missing field
 * but treats an explicit null as a value, and two nulls collide.
 * `claimedAt` is when the current claim was taken; the reconciler reads it
 * to find claims a crashed worker left behind. `collectFailures` counts
 * collects that failed or died (a crashed worker counts); each one releases
 * the step to be collected again, and the job fails only when they run out.
 * `deliveredAt` is when the vendor first reported the result done. It is
 * the one fact that says we were billed and the result exists: a delivered
 * step is never timed out, and failing it is ours (`collect_failed`), not
 * the vendor's.
 */
const renderStepSchema = new Schema(
  {
    jobId: { type: Schema.Types.ObjectId, ref: "RenderJob", required: true, index: true },
    stepIndex: { type: Number, required: true },
    type: { type: String, enum: renderStepTypeSchema.options, required: true },
    status: {
      type: String,
      enum: renderStepStatusSchema.options,
      required: true,
      default: renderStepStatusSchema.enum.queued,
    },
    model: { type: String, default: null },
    vendorRequestId: { type: String },
    prompt: { type: String, default: null },
    actualPrompt: { type: String, default: null },
    artifactKey: { type: String, default: null },
    estimatedCostUsd: { type: Number, default: null },
    billableUnits: { type: Number, default: null },
    error: { type: String, default: null },
    claimedAt: { type: Date, default: null },
    collectFailures: { type: Number, default: 0 },
    deliveredAt: { type: Date, default: null },
    submittedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

renderStepSchema.index({ jobId: 1, stepIndex: 1 }, { unique: true });
renderStepSchema.index({ vendorRequestId: 1 }, { unique: true, sparse: true });
renderStepSchema.index({ status: 1, submittedAt: 1 });
renderStepSchema.index({ status: 1, claimedAt: 1 });

export const RenderStep = model("RenderStep", renderStepSchema);
export { renderStepSchema };
