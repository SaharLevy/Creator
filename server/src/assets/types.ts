import type { HydratedDocument, InferRawDocTypeFromSchema, InferSchemaType } from "mongoose";
import type { assetSchema } from "./model.js";

export type {
  Asset as AssetResponse,
  AssetAngle,
  AssetKind,
  ModerationStatus,
  UploadUrlResponse,
} from "@creator/shared";

export type AssetDoc = HydratedDocument<InferSchemaType<typeof assetSchema>>;
export type AssetData = Omit<InferRawDocTypeFromSchema<typeof assetSchema>, "_id">;
