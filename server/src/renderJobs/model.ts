import { failureCodeSchema, renderJobKindSchema, renderJobStatusSchema } from "@creator/shared";
import { model, Schema } from "mongoose";

/**
 * What was actually sent, frozen on the job. A re-render is a new job with
 * whatever the character's current sheet is; this record is how an old
 * render stays explainable after the sheet or the template has moved on.
 */
const jobCharacterSchema = new Schema(
  {
    characterId: { type: Schema.Types.ObjectId, ref: "Character", required: true },
    generation: { type: Number, required: true },
    sheetKeys: { type: [String], required: true },
  },
  { _id: false }
);

/**
 * `sheetGeneration` is decided when a sheet job is created, not when its
 * result arrives, so collecting the same result twice writes the same
 * generation instead of bumping it again.
 */
const jobInputsSchema = new Schema(
  {
    sourceVideoKey: { type: String, default: null },
    characters: { type: [jobCharacterSchema], default: [] },
    photoKeys: { type: [String], default: [] },
    sheetGeneration: { type: Number, default: null },
  },
  { _id: false }
);

/**
 * One attempt. A project is the order; a job is one trip to the kitchen.
 * `kind` branches the worker — a sheet job and a render job cost different
 * amounts and fail differently — so `projectId` is set on renders and
 * `characterId` on sheets. `provider` is the adapter it was submitted on; a
 * job is never asked about on a different one. `creditsHeld` is what a
 * refund gives back: never recomputed from the template, whose price may
 * have changed. `estimatedCostUsd` and `billableUnits` are the steps' sums,
 * written when the job completes. Stuck work is found through
 * `renderSteps.submittedAt`, not here.
 */
const renderJobSchema = new Schema(
  {
    kind: { type: String, enum: renderJobKindSchema.options, required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", default: null, index: true },
    characterId: { type: Schema.Types.ObjectId, ref: "Character", default: null, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    provider: { type: String, required: true },
    status: {
      type: String,
      enum: renderJobStatusSchema.options,
      required: true,
      default: renderJobStatusSchema.enum.queued,
    },
    creditsHeld: { type: Number, required: true, default: 0 },
    estimatedCostUsd: { type: Number, default: null },
    billableUnits: { type: Number, default: null },
    failureCode: { type: String, enum: [...failureCodeSchema.options, null], default: null },
    failureDetail: { type: String, default: null },
    inputs: { type: jobInputsSchema, required: true },
    startedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

renderJobSchema.index({ status: 1, createdAt: 1 });

export const RenderJob = model("RenderJob", renderJobSchema);
export { renderJobSchema };
