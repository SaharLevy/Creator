import type { HydratedDocument, InferRawDocTypeFromSchema, InferSchemaType, Types } from "mongoose";
import type { assetSchema } from "./model.js";

export type { Asset as AssetResponse, UploadUrlResponse } from "@creator/shared";

export type AssetDoc = HydratedDocument<InferSchemaType<typeof assetSchema>>;
export type AssetData = Omit<InferRawDocTypeFromSchema<typeof assetSchema>, "_id">;

/**
 * What a caller supplies; everything else is a schema default or a timestamp.
 * `_id` is optional so an upload can name its storage key after the id.
 */
export type NewAsset = Pick<AssetData, "userId" | "storageKey"> & { _id?: Types.ObjectId };
