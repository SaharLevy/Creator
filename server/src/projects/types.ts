import type { HydratedDocument, InferRawDocTypeFromSchema, InferSchemaType, Types } from "mongoose";
import type { overlayConfigSchema, pipelineSnapshotSchema, projectSchema } from "./model.js";

export type {
  OverlayConfig as OverlayConfigResponse,
  Project as ProjectResponse,
  ProjectStatus,
} from "@creator/shared";

export type ProjectDoc = HydratedDocument<InferSchemaType<typeof projectSchema>>;
export type ProjectData = Omit<InferRawDocTypeFromSchema<typeof projectSchema>, "_id">;
export type OverlayConfig = InferSchemaType<typeof overlayConfigSchema>;
export type PipelineSnapshot = InferSchemaType<typeof pipelineSnapshotSchema>;

/** What the repo writes on create; outputs, status and overlay start as schema defaults. */
export type NewProject = Pick<
  ProjectData,
  | "userId"
  | "templateId"
  | "templateVersion"
  | "pipelineSnapshot"
  | "characterIds"
  | "fieldValues"
  | "shareSlug"
>;

/** What a caller asks for. */
export interface CreateProjectInput {
  templateId: Types.ObjectId;
  characterIds: Types.ObjectId[];
  fieldValues: Record<string, string>;
}

export interface ProjectOutputs {
  masterKey?: string;
  exportKey?: string;
  posterKey?: string;
}
