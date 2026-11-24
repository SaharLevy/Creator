import type { HydratedDocument, InferRawDocTypeFromSchema, InferSchemaType } from "mongoose";
import type { overlayDefaultsSchema, pipelineStepSchema, templateSchema } from "./model.js";

export type { Template as TemplateResponse, TemplateField } from "@creator/shared";

export type TemplateDoc = HydratedDocument<InferSchemaType<typeof templateSchema>>;
export type TemplateData = Omit<InferRawDocTypeFromSchema<typeof templateSchema>, "_id">;
export type PipelineStep = InferSchemaType<typeof pipelineStepSchema>;
export type OverlayDefaults = InferSchemaType<typeof overlayDefaultsSchema>;

/** What a caller supplies; timestamps are Mongo's and `featured` defaults to false. */
export type NewTemplate = Omit<TemplateData, "createdAt" | "updatedAt" | "featured"> &
  Partial<Pick<TemplateData, "featured">>;

/** What an author supplies; the price comes from the vendor rate in `Manager.create`. */
export type AuthoredTemplate = Omit<NewTemplate, "costCredits">;
