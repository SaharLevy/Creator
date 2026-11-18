import type { HydratedDocument, InferRawDocTypeFromSchema, InferSchemaType, Types } from "mongoose";
import type { ledgerEntrySchema } from "./model.js";

export type { LedgerEntry as LedgerEntryResponse, LedgerReason } from "@creator/shared";

export type LedgerEntryDoc = HydratedDocument<InferSchemaType<typeof ledgerEntrySchema>>;
/** What a caller supplies; `createdAt` is the schema's timestamp. */
export type LedgerEntryData = Omit<
  InferRawDocTypeFromSchema<typeof ledgerEntrySchema>,
  "_id" | "createdAt"
>;

/** A charge row the settle sweep will refund; `delta` is negative. */
export interface UnsettledCharge {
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
