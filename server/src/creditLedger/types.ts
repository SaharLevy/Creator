import { ledgerReasonSchema } from "@creator/shared";
import type { HydratedDocument, InferRawDocTypeFromSchema, InferSchemaType, Types } from "mongoose";
import type { z } from "zod";
import type { ledgerEntrySchema } from "./model.js";

export type { LedgerEntry as LedgerEntryResponse, LedgerReason } from "@creator/shared";

export type LedgerEntryDoc = HydratedDocument<InferSchemaType<typeof ledgerEntrySchema>>;
/** What a caller supplies; `createdAt` is the schema's timestamp. */
export type LedgerEntryData = Omit<
  InferRawDocTypeFromSchema<typeof ledgerEntrySchema>,
  "_id" | "createdAt"
>;

/** The reasons a job is charged under; the rest are purchases, grants and refunds. */
export const chargeReasonSchema = ledgerReasonSchema.extract(["render", "sheet"]);
export type ChargeReason = z.infer<typeof chargeReasonSchema>;

/** A charge whose job was never written, for the settle sweep; `delta` is negative. */
export interface OrphanCharge {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  jobId: Types.ObjectId;
  delta: number;
}

/** A paid job's charge: the id the job will be created with, and what it cost. */
export interface Charge {
  jobId: Types.ObjectId;
  credits: number;
}
