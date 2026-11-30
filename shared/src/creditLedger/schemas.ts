import { z } from "zod";
import { isoDateString, objectIdString } from "../common/schemas.js";

export const ledgerReasonSchema = z.enum(["purchase", "render", "sheet", "refund", "grant"]);
export type LedgerReason = z.infer<typeof ledgerReasonSchema>;

/**
 * Append-only: never update a row, never delete one. `delta` is a change
 * rather than a total, so "why do I have 3 credits" is answerable by reading
 * rows. `stripePaymentId` is omitted from the response — it is Stripe's id and
 * the server's duplicate guard, not something the browser needs.
 */
export const ledgerEntrySchema = z.object({
  _id: objectIdString,
  userId: objectIdString,
  delta: z.number().int(),
  reason: ledgerReasonSchema,
  jobId: objectIdString.nullable(),
  createdAt: isoDateString,
});
export type LedgerEntry = z.infer<typeof ledgerEntrySchema>;

export const ledgerResponseSchema = z.object({
  balance: z.number().int().nonnegative(),
  entries: z.array(ledgerEntrySchema),
});
export type LedgerResponse = z.infer<typeof ledgerResponseSchema>;

export const creditPackSchema = z.object({
  id: z.string().min(1),
  credits: z.number().int().positive(),
  priceUsd: z.number().positive(),
});
export type CreditPack = z.infer<typeof creditPackSchema>;

/** Where the browser goes to pay: Stripe's hosted checkout page. */
export const checkoutSessionSchema = z.object({
  url: z.url(),
});
export type CheckoutSession = z.infer<typeof checkoutSessionSchema>;
