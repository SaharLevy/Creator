import { ledgerReasonSchema } from "@creator/shared";
import { model, Schema } from "mongoose";

/**
 * Append-only: never update a row, never delete one. `delta` is a change,
 * not a total; the balance is the sum. `stripePaymentId` is unique and
 * sparse — Stripe delivers the same webhook more than once, and the second
 * insert failing is the duplicate guard.
 */
const ledgerEntrySchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    delta: { type: Number, required: true },
    reason: { type: String, enum: ledgerReasonSchema.options, required: true },
    jobId: { type: Schema.Types.ObjectId, ref: "RenderJob", default: null },
    stripePaymentId: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

ledgerEntrySchema.index({ userId: 1, createdAt: -1 });
ledgerEntrySchema.index({ jobId: 1 }, { sparse: true });
ledgerEntrySchema.index({ stripePaymentId: 1 }, { unique: true, sparse: true });

export const LedgerEntry = model("LedgerEntry", ledgerEntrySchema);
export { ledgerEntrySchema };
