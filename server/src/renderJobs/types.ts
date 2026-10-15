import type { renderJobKindSchema } from "@creator/shared";
import type { HydratedDocument, InferRawDocTypeFromSchema, InferSchemaType } from "mongoose";
import type { renderJobSchema, sheetJobSchema, videoJobSchema } from "./model.js";

export type {
  FailureCode,
  RenderJobKind,
  RenderJobStatus,
  RenderJobStatusResponse,
} from "@creator/shared";

type JobBase = Omit<InferSchemaType<typeof renderJobSchema>, "kind">;

/** A literal `kind` on each, so `job.kind === renderJobKindSchema.enum.sheet` narrows the union. */
export type SheetJobData = JobBase &
  InferSchemaType<typeof sheetJobSchema> & { kind: typeof renderJobKindSchema.enum.sheet };
export type VideoJobData = JobBase &
  InferSchemaType<typeof videoJobSchema> & { kind: typeof renderJobKindSchema.enum.render };

export type SheetJobDoc = HydratedDocument<SheetJobData>;
export type VideoJobDoc = HydratedDocument<VideoJobData>;
export type RenderJobDoc = SheetJobDoc | VideoJobDoc;

type NewJobBase = Pick<InferRawDocTypeFromSchema<typeof renderJobSchema>, "userId" | "provider">;

/** What a caller supplies; `kind` comes from the model, the rest from schema defaults. */
export type NewSheetJob = NewJobBase &
  Omit<InferRawDocTypeFromSchema<typeof sheetJobSchema>, "_id">;
export type NewVideoJob = NewJobBase &
  Omit<InferRawDocTypeFromSchema<typeof videoJobSchema>, "_id">;

export interface JobTotals {
  billableUnits: number | null;
  estimatedCostUsd: number | null;
}
