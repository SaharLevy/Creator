import type { HydratedDocument, InferSchemaType } from "mongoose";
import type { overlayConfigSchema, pipelineSnapshotSchema, projectSchema } from "./model.js";

export type {
  OverlayConfig as OverlayConfigResponse,
  Project as ProjectResponse,
  ProjectStatus,
} from "@creator/shared";

export type ProjectDoc = HydratedDocument<InferSchemaType<typeof projectSchema>>;
export type ProjectData = InferSchemaType<typeof projectSchema>;
export type OverlayConfig = InferSchemaType<typeof overlayConfigSchema>;
export type PipelineSnapshot = InferSchemaType<typeof pipelineSnapshotSchema>;
