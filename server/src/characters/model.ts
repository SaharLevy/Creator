import { characterStatusSchema } from "@creator/shared";
import { model, Schema } from "mongoose";

/**
 * Captured before any upload is accepted. The exact wording is stored, not a
 * boolean — a boolean says nothing about what was agreed to when it is
 * disputed eighteen months later. Both `version` and `wording` come from the
 * server's own copy (`characterConsent` in shared), never from the request.
 */
const consentSchema = new Schema(
  {
    version: { type: String, required: true },
    wording: { type: String, required: true },
    acceptedAt: { type: Date, required: true },
  },
  { _id: false }
);

/**
 * A named person, their photos, and the four sheet panels that stand in for
 * them. `assetIds` holds only the photos that passed checks, so its length
 * is the usable-photo count. `sheetKeys` is ordered face, front, side, back
 * — the edit prompt cites them as Image 1..4 in that order. A new sheet
 * writes new keys and bumps `generation`, never overwrites; a re-render
 * always uses the current one. `deletedAt` is a soft delete because
 * projects point here; thirty days later the character and every sheet it
 * ever had are deleted for good (`Manager.purgeDeleted`).
 */
const characterSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    label: { type: String, required: true },
    assetIds: { type: [Schema.Types.ObjectId], ref: "Asset", required: true },
    sheetKeys: { type: [String], required: true, default: [] },
    status: {
      type: String,
      enum: characterStatusSchema.options,
      required: true,
      default: characterStatusSchema.enum.pending,
    },
    generation: { type: Number, required: true, default: 1 },
    consent: { type: consentSchema, required: true },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

characterSchema.index({ deletedAt: 1 });
characterSchema.index({ status: 1, updatedAt: 1 });

export const Character = model("Character", characterSchema);
export { characterSchema };
