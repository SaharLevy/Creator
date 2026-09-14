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
