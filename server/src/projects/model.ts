import {
  aspectRatioSchema,
  failureCodeSchema,
  overlayFontSchema,
  overlayPositionSchema,
  projectStatusSchema,
  resolutionSchema,
} from "@creator/shared";
import { model, Schema } from "mongoose";
import { fieldSchema, pipelineStepSchema } from "../templates/model.js";

/**
 * How the free layer looks. Change anything here and FFmpeg redraws over
 * the stored master — no AI, no charge. The words are not stored here: they
 * are `fieldValues`, placed by the template's `lineFields`. `showAt`
 * becomes `enable='gte(t,N)'`.
 */
const overlayConfigSchema = new Schema(
  {
    font: { type: String, enum: overlayFontSchema.options, required: true },
    color: { type: String, required: true },
    position: { type: String, enum: overlayPositionSchema.options, required: true },
    showAt: { type: Number, required: true },
  },
  { _id: false }
);

/**
 * A copy of the template's recipe at the moment the project was made. In
 * March they render and share a link; in June the template improves; in
 * July they re-render — without this they would get a different video. Same
 * reason an invoice stores the price paid rather than pointing at today's.
 * `fieldSchema` is in it so later edits are checked against the fields this
 * project's `lineFields` and prompts were written for.
 */
const pipelineSnapshotSchema = new Schema(
  {
    sourceVideoKey: { type: String, required: true },
    durationSeconds: { type: Number, required: true },
    resolution: { type: String, enum: resolutionSchema.options, required: true },
    aspectRatio: { type: String, enum: aspectRatioSchema.options, required: true },
    seed: { type: Number, required: true },
    audio: { type: Boolean, required: true },
    steps: { type: [pipelineStepSchema], required: true },
    fieldSchema: { type: [fieldSchema], required: true },
  },
  { _id: false }
);

/**
 * A change to a video that is being made: the answers and look the render
 * or redraw was started with. A field left `null` keeps what is stored.
 * It becomes the project's `fieldValues` and `overlayConfig` in the same
 * write as the new export, and is dropped if the job fails, so those two
 * always describe the video the project holds.
 */
const pendingSchema = new Schema(
  {
    fieldValues: { type: Map, of: String, default: null },
    overlayConfig: { type: overlayConfigSchema, default: null },
  },
  { _id: false }
);

/**
 * One user's video. `characterIds` is ordered — the prompt refers to
 * `{{face:0}}`, `{{face:1}}` — and holds one id for MVP. `shareSlug` lives
 * here rather than on the job so a re-render never breaks a link already
 * sent. `status` mirrors the latest job so the projects page is one query;
 * it is written from one manager function only.
 *
 * `fieldValues` and `overlayConfig` are what the video shows, or a draft's
 * answers before there is one. A change to a project with a video waits in
 * `pending`, set only while `rendering`. `activeJobId` is the job of the
 * latest claim: only that job may write the outputs, so a stale worker
 * can't overwrite a newer change.
 */
const projectSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    templateId: { type: Schema.Types.ObjectId, ref: "Template", required: true },
    templateVersion: { type: Number, required: true },
    pipelineSnapshot: { type: pipelineSnapshotSchema, required: true },
    characterIds: { type: [Schema.Types.ObjectId], ref: "Character", required: true },
    fieldValues: { type: Map, of: String, required: true, default: {} },
    overlayConfig: { type: overlayConfigSchema, default: null },
    pending: { type: pendingSchema, default: null },
    activeJobId: { type: Schema.Types.ObjectId, ref: "RenderJob", default: null },
    masterKey: { type: String, default: null },
    exportKey: { type: String, default: null },
    posterKey: { type: String, default: null },
    shareSlug: { type: String, required: true, unique: true },
    status: {
      type: String,
      enum: projectStatusSchema.options,
      required: true,
      default: projectStatusSchema.enum.draft,
    },
    failureCode: { type: String, enum: [...failureCodeSchema.options, null], default: null },
  },
  { timestamps: true }
);

projectSchema.index({ status: 1, updatedAt: 1 });

export const Project = model("Project", projectSchema);
export { overlayConfigSchema, pipelineSnapshotSchema, projectSchema };
