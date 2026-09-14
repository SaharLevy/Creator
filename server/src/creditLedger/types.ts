import type { HydratedDocument, InferRawDocTypeFromSchema, InferSchemaType } from "mongoose";
import type { ledgerEntrySchema } from "./model.js";

export type { LedgerEntry as LedgerEntryResponse, LedgerReason } from "@creator/shared";

export type LedgerEntryDoc = HydratedDocument<InferSchemaType<typeof ledgerEntrySchema>>;
export type LedgerEntryData = Omit<InferRawDocTypeFromSchema<typeof ledgerEntrySchema>, "_id">;
