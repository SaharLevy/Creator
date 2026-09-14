import { assetAngleSchema, assetKindSchema, moderationStatusSchema } from "@creator/shared";
import { model, Schema } from "mongoose";

/** Stored rather than recalculated, so the UI can say *why* a photo was rejected months later. */
const qualityChecksSchema = new Schema(
  {
    sharpness: { type: Number, default: null },
    brightness: { type: Number, default: null },
    faceCount: { type: Number, default: null },
    eyesOpen: { type: Boolean, default: null },
    sunglasses: { type: Boolean, default: null },
    passed: { type: Boolean, required: true },
    failureReasons: { type: [String], required: true, default: [] },
  },
  { _id: false }
);

/**
 * An uploaded photo. Separate from characters because the same photo is
 * reused across every video they make. `storageKey` is a path, never a URL.
 * `moderation` starts `pending` and nothing downstream may use the photo
 * until it is `ok`.
 */
const assetSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    storageKey: { type: String, required: true },
    kind: { type: String, enum: assetKindSchema.options, required: true },
    angle: { type: String, enum: [...assetAngleSchema.options, null], default: null },
    qualityChecks: { type: qualityChecksSchema, default: null },
    moderation: {
      type: String,
      enum: moderationStatusSchema.options,
      required: true,
      default: "pending",
    },
  },
  { timestamps: true }
);

export const Asset = model("Asset", assetSchema);
export { assetSchema };
