import type { HydratedDocument, InferRawDocTypeFromSchema, InferSchemaType } from "mongoose";
import type { z } from "zod";
import type { renderStepSchema, renderStepStatusSchema, renderStepTypeSchema } from "./model.js";

export type RenderStepDoc = HydratedDocument<InferSchemaType<typeof renderStepSchema>>;
export type RenderStepData = Omit<InferRawDocTypeFromSchema<typeof renderStepSchema>, "_id">;
export type RenderStepStatus = z.infer<typeof renderStepStatusSchema>;
export type RenderStepType = z.infer<typeof renderStepTypeSchema>;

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
