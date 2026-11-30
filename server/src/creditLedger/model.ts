import { ledgerReasonSchema } from "@creator/shared";
import { model, Schema } from "mongoose";

/**
 * Append-only: never update a row, never delete one. `delta` is a change,
 * not a total; the balance is the sum. `stripePaymentId` holds the Checkout
 * Session id (`cs_...`), not a charge id; a refund or dispute handler looks
 * the session up to find the charge. It is unique and sparse — Stripe
 * delivers the same webhook more than once, and the second insert failing
 * is the duplicate guard. It has no default on purpose: a
 * sparse index skips a missing field but indexes a stored null, so every
 * non-Stripe row would collide with the first.
 *
 * `{ jobId, reason }` is unique for the same reason, on refunds: a job has
 * one charge row (`render` or `sheet`) and at most one `refund` row, so if
 * finalize and the reconciler both decide to refund a job, the second insert
 * fails instead of paying the user back twice. Partial on `jobId` being set,
 * so purchases and grants (no job) never collide. `Manager.refund` treats
 * that duplicate-key error as "already refunded". The plain `jobId` index is
 * for reads: Mongo only uses a partial index when the query repeats its
 * filter, so `find({ jobId })` would otherwise scan the ledger.
 * `{ reason, createdAt }` is the settle sweep's: recent charges only.
 */
const ledgerEntrySchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    delta: { type: Number, required: true },
    reason: { type: String, enum: ledgerReasonSchema.options, required: true },
    jobId: { type: Schema.Types.ObjectId, ref: "RenderJob", default: null },
    stripePaymentId: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

ledgerEntrySchema.index({ userId: 1, createdAt: -1 });
ledgerEntrySchema.index({ reason: 1, createdAt: 1 });
ledgerEntrySchema.index({ jobId: 1 });
ledgerEntrySchema.index(
  { jobId: 1, reason: 1 },
  { unique: true, partialFilterExpression: { jobId: { $type: "objectId" } } }
);
ledgerEntrySchema.index({ stripePaymentId: 1 }, { unique: true, sparse: true });

export const LedgerEntry = model("LedgerEntry", ledgerEntrySchema);
export { ledgerEntrySchema };
