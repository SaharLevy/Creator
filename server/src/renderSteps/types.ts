import type { HydratedDocument, InferRawDocTypeFromSchema, InferSchemaType } from "mongoose";
import type { z } from "zod";
import type {
  claimStatusSchema,
  renderStepSchema,
  renderStepStatusSchema,
  renderStepTypeSchema,
} from "./model.js";

export type RenderStepDoc = HydratedDocument<InferSchemaType<typeof renderStepSchema>>;
export type RenderStepData = Omit<InferRawDocTypeFromSchema<typeof renderStepSchema>, "_id">;
export type RenderStepStatus = z.infer<typeof renderStepStatusSchema>;
export type RenderStepType = z.infer<typeof renderStepTypeSchema>;
/** The two claim statuses: work taken by a worker that may have died holding it. */
export type ClaimStatus = z.infer<typeof claimStatusSchema>;

/**
 * The step as the caller last saw it. A write that follows is conditional on
 * both fields, so a worker whose claim was released and taken by another
 * can't move the step out from under the new holder.
 */
export type SeenStep = Pick<RenderStepDoc, "_id" | "status" | "claimedAt">;

export type NewRenderStep = Pick<RenderStepData, "jobId" | "stepIndex" | "type">;

export interface SubmittedFields {
  model: string;
  vendorRequestId: string;
  prompt: string | null;
  estimatedCostUsd: number | null;
}

export interface CompletedFields {
  artifactKey: string | null;
  actualPrompt?: string | null;
  billableUnits?: number | null;
}
