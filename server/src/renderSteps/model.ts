import { model, Schema } from "mongoose";

export const RENDER_STEP_STATUSES = ["queued", "submitted", "completed", "failed"] as const;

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
 */
const renderStepSchema = new Schema(
  {
    jobId: { type: Schema.Types.ObjectId, ref: "RenderJob", required: true, index: true },
    stepIndex: { type: Number, required: true },
    type: { type: String, enum: ["edit", "ffmpeg", "sheet"], required: true },
    status: { type: String, enum: RENDER_STEP_STATUSES, required: true, default: "queued" },
    model: { type: String, default: null },
    vendorRequestId: { type: String },
    prompt: { type: String, default: null },
    actualPrompt: { type: String, default: null },
    artifactKey: { type: String, default: null },
    estimatedCostUsd: { type: Number, default: null },
    billableUnits: { type: Number, default: null },
    error: { type: String, default: null },
    submittedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

renderStepSchema.index({ jobId: 1, stepIndex: 1 }, { unique: true });
renderStepSchema.index({ vendorRequestId: 1 }, { unique: true, sparse: true });
renderStepSchema.index({ status: 1, submittedAt: 1 });

export const RenderStep = model("RenderStep", renderStepSchema);
export { renderStepSchema };
