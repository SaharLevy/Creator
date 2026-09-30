import { assetKindSchema, moderationStatusSchema } from "@creator/shared";
import { model, Schema } from "mongoose";

/**
 * An uploaded photo. Separate from characters because the same photo is
 * reused across every video they make. `storageKey` is a path, never a URL.
 * `moderation` starts `pending` and nothing downstream may use the photo
 * until it is `ok`. `qualityPassed` is `null` until the quality check runs;
 * only the verdict is stored, not the scores behind it.
 */
const assetSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    storageKey: { type: String, required: true },
    kind: { type: String, enum: assetKindSchema.options, required: true },
    qualityPassed: { type: Boolean, default: null },
    moderation: {
      type: String,
      enum: moderationStatusSchema.options,
      required: true,
      default: moderationStatusSchema.enum.pending,
    },
  },
  { timestamps: true }
);

export const Asset = model("Asset", assetSchema);
export { assetSchema };
