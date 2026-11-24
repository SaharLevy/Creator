import {
  aspectRatioSchema,
  fieldInputTypeSchema,
  fieldKindSchema,
  occasionSchema,
  overlayPositionSchema,
  resolutionSchema,
  templateStatusSchema,
} from "@creator/shared";
import { model, Schema } from "mongoose";
import { pipelineStepTypeSchema } from "../renderSteps/model.js";

/**
 * One blank the user fills in. `kind` decides whether changing it is free
 * (overlay, FFmpeg) or a paid render (diegetic, the model). On a diegetic
 * field `maxLength` is a quality rule — long text renders as mush.
 */
const fieldSchema = new Schema(
  {
    key: { type: String, required: true },
    label: { type: String, required: true },
    kind: { type: String, enum: fieldKindSchema.options, required: true },
    inputType: { type: String, enum: fieldInputTypeSchema.options, required: true },
    maxLength: { type: Number, required: true },
    required: { type: Boolean, required: true },
  },
  { _id: false }
);

/**
 * What FFmpeg draws. `lineFields` names the field keys whose values go on
 * the two lines, top first — the words always come from the project's
 * `fieldValues`, never from a second copy. The style is the default until
 * the user picks their own. `showAt` is set per template against footage
 * whose length is known — the text appears once the camera has settled.
 */
const overlayDefaultsSchema = new Schema(
  {
    lineFields: { type: [String], required: true },
    font: { type: String, required: true },
    color: { type: String, required: true },
    position: { type: String, enum: overlayPositionSchema.options, required: true },
    showAt: { type: Number, required: true },
  },
  { _id: false }
);

/**
 * The recipe, as an ordered list so a template that needs two paid passes
 * is a data change rather than a worker change. Each step's input is the
 * previous step's artifact; the first step's input is the source clip.
 * `edit` steps carry the prompt template (`studio/ideas/<slug>/edit.txt`),
 * phrased as an edit of Video 1 and filled at run time. `ffmpeg` steps
 * carry the overlay defaults. Render parameters that apply to the whole
 * template (duration, resolution, seed) live on the template itself.
 */
const pipelineStepSchema = new Schema(
  {
    type: { type: String, enum: pipelineStepTypeSchema.options, required: true },
    promptTemplate: { type: String },
    overlayDefaults: { type: overlayDefaultsSchema },
  },
  { _id: false }
);

/**
 * `posterKey` is the 9:16 card every template shows. `heroImageKey` is the
 * 16:9 key art for the home hero, so only a featured template needs one;
 * on a phone the hero falls back to the poster. At most one template is
 * `featured` (the partial unique index below), which is how the hero is
 * picked by hand.
 */
const templateSchema = new Schema(
  {
    slug: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    version: { type: Number, required: true, default: 1 },
    occasions: { type: [String], enum: occasionSchema.options, required: true, index: true },
    sourceVideoKey: { type: String, required: true },
    previewKey: { type: String, required: true },
    posterKey: { type: String, required: true },
    heroImageKey: {
      type: String,
      required: [
        function (this: { featured: boolean }) {
          return this.featured;
        },
        "a featured template needs a heroImageKey",
      ],
    },
    featured: { type: Boolean, required: true, default: false },
    status: {
      type: String,
      enum: templateStatusSchema.options,
      required: true,
      default: templateStatusSchema.enum.draft,
    },
    costCredits: {
      type: Number,
      required: true,
      min: 1,
      validate: { validator: Number.isInteger, message: "{PATH} must be a whole number" },
    },
    durationSeconds: { type: Number, required: true },
    resolution: { type: String, enum: resolutionSchema.options, required: true },
    aspectRatio: { type: String, enum: aspectRatioSchema.options, required: true },
    seed: { type: Number, required: true },
    audio: { type: Boolean, required: true, default: true },
    fieldSchema: { type: [fieldSchema], required: true },
    pipeline: { type: [pipelineStepSchema], required: true },
  },
  { timestamps: true }
);
templateSchema.index(
  { featured: 1 },
  { unique: true, partialFilterExpression: { featured: true } }
);

export const Template = model("Template", templateSchema);
export { fieldSchema, overlayDefaultsSchema, pipelineStepSchema, templateSchema };
