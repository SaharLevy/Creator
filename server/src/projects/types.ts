import { type FieldValues, projectStatusSchema } from "@creator/shared";
import type { HydratedDocument, InferRawDocTypeFromSchema, InferSchemaType, Types } from "mongoose";
import type { z } from "zod";
import type { overlayConfigSchema, pipelineSnapshotSchema, projectSchema } from "./model.js";

export type {
  FieldValues,
  OverlayConfig as OverlayConfigResponse,
  Project as ProjectResponse,
  ProjectStatus,
  PublicProject as PublicProjectResponse,
  RequestRenderBody,
  UpdateOverlayBody,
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
  fieldValues: FieldValues;
}

export interface ProjectOutputs {
  masterKey?: string;
  exportKey?: string;
  posterKey?: string;
}

/** What `setStatus` may write: `rendering` is set only by a claim. */
export const settledStatusSchema = projectStatusSchema.exclude(["rendering"]);
export type SettledStatus = z.infer<typeof settledStatusSchema>;

/** The answers and look a new export was drawn with, saved beside it. */
export interface MadeWith {
  fieldValues: Map<string, string>;
  overlayConfig: OverlayConfig | null;
}
