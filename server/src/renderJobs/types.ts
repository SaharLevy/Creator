import type { HydratedDocument, InferRawDocTypeFromSchema, InferSchemaType } from "mongoose";
import type { renderJobSchema } from "./model.js";

export type {
  FailureCode,
  RenderJobKind,
  RenderJobStatus,
  RenderJobStatusResponse,
} from "@creator/shared";

export type RenderJobDoc = HydratedDocument<InferSchemaType<typeof renderJobSchema>>;
export type RenderJobData = Omit<InferRawDocTypeFromSchema<typeof renderJobSchema>, "_id">;

/** What a caller supplies; status, money and failure fields start as schema defaults. */
export type NewRenderJob = Pick<
  RenderJobData,
  "kind" | "projectId" | "characterId" | "userId" | "provider" | "inputs"
>;

export interface JobTotals {
  billableUnits: number | null;
  estimatedCostUsd: number | null;
}
