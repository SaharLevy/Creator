import type { HydratedDocument, InferRawDocTypeFromSchema, InferSchemaType } from "mongoose";
import type { overlayConfigSchema, pipelineSnapshotSchema, projectSchema } from "./model.js";

export type {
  OverlayConfig as OverlayConfigResponse,
  Project as ProjectResponse,
  ProjectStatus,
  PublicProject as PublicProjectResponse,
} from "@creator/shared";

export type ProjectDoc = HydratedDocument<InferSchemaType<typeof projectSchema>>;
export type ProjectData = Omit<InferRawDocTypeFromSchema<typeof projectSchema>, "_id">;
export type OverlayConfig = InferSchemaType<typeof overlayConfigSchema>;
export type PipelineSnapshot = InferSchemaType<typeof pipelineSnapshotSchema>;
