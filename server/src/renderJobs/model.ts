import { failureCodeSchema, renderJobKindSchema, renderJobStatusSchema } from "@creator/shared";
import { model, Schema } from "mongoose";
import { providerNameSchema } from "../video/provider.js";
import type { SheetJobData, VideoJobData } from "./types.js";

/**
 * One attempt. A project is the order; a job is one trip to the kitchen.
 * `kind` is the discriminator key: a sheet job and a render job cost
 * different amounts, fail differently, and carry different inputs, so each
 * kind has its own schema below and only its own fields. `provider` is the
 * adapter it was submitted on; a job is never asked about on a different
 * one. `creditsHeld` is what a refund gives back: never recomputed from the
 * template, whose price may have changed. `estimatedCostUsd` and
 * `billableUnits` are the steps' sums, written when the job completes. Stuck
 * work is found through `renderSteps.submittedAt`, not here.
 */
const renderJobSchema = new Schema(
  {
    kind: { type: String, enum: renderJobKindSchema.options, required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    provider: { type: String, enum: providerNameSchema.options, required: true },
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
    startedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
  },
  { timestamps: true, discriminatorKey: "kind" }
);

/**
 * `required` on an array only rejects null; Mongoose defaults arrays to `[]`,
 * which passes it. A job sent with nothing in a list it needs is a paid call
 * that can only fail, so the list must also be non-empty.
 */
const notEmpty = {
  validator: (list: unknown[]) => list.length > 0,
  message: "{PATH} must not be empty",
};

/**
 * A character's sheet. `newGeneration` is the sheet version this job
 * creates, decided when the job is created rather than when its result
 * arrives, so collecting the same result twice writes the same generation
 * instead of bumping it again.
 */
const sheetJobSchema = new Schema({
  characterId: { type: Schema.Types.ObjectId, ref: "Character", required: true },
  photoKeys: { type: [String], required: true, validate: notEmpty },
  newGeneration: { type: Number, required: true },
});

/**
 * What a render actually sent, frozen on the job. A re-render is a new job
 * with whatever the character's current sheet is; this record is how an old
 * render stays explainable after the sheet or the template has moved on.
 * `characterId` isn't read by the pipeline (the prompt needs only
 * `sheetKeys`); it stays so "whose face is in this render" is a lookup, not
 * a parse of storage paths, when support or a deletion request asks.
 */
const jobCharacterSchema = new Schema(
  {
    characterId: { type: Schema.Types.ObjectId, ref: "Character", required: true },
    sheetKeys: { type: [String], required: true, validate: notEmpty },
  },
  { _id: false }
);

/** A project's video: the edit of the template clip, then the overlay. */
const videoJobSchema = new Schema({
  projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
  sourceVideoKey: { type: String, required: true },
  characters: { type: [jobCharacterSchema], required: true, validate: notEmpty },
});

/**
 * Every index lives on the base schema, so the one collection gets them all
 * however the job was created. Sheet jobs have no `projectId` and render
 * jobs no `characterId`; a missing field just indexes as null.
 */
renderJobSchema.index({ projectId: 1 });
renderJobSchema.index({ characterId: 1 });
renderJobSchema.index({ status: 1, createdAt: 1 });
renderJobSchema.index({ status: 1, finishedAt: 1 });

/** Reads go through `RenderJob`; creates go through the kind's own model, which sets `kind`. */
export const RenderJob = model("RenderJob", renderJobSchema);
export const SheetJob = RenderJob.discriminator<SheetJobData>(
  "SheetJob",
  sheetJobSchema,
  renderJobKindSchema.enum.sheet
);
export const VideoJob = RenderJob.discriminator<VideoJobData>(
  "VideoJob",
  videoJobSchema,
  renderJobKindSchema.enum.render
);
export { renderJobSchema, sheetJobSchema, videoJobSchema };
