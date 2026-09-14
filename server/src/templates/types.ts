import type { HydratedDocument, InferSchemaType } from "mongoose";
import type { overlayDefaultsSchema, pipelineStepSchema, templateSchema } from "./model.js";

export type { Template as TemplateResponse, TemplateField } from "@creator/shared";

export type TemplateDoc = HydratedDocument<InferSchemaType<typeof templateSchema>>;
export type TemplateData = InferSchemaType<typeof templateSchema>;
export type PipelineStep = InferSchemaType<typeof pipelineStepSchema>;
export type OverlayDefaults = InferSchemaType<typeof overlayDefaultsSchema>;
