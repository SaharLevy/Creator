import type { HydratedDocument, InferRawDocTypeFromSchema, InferSchemaType } from "mongoose";
import type { assetSchema } from "./model.js";

export type { Asset as AssetResponse, AssetKind } from "@creator/shared";

export type AssetDoc = HydratedDocument<InferSchemaType<typeof assetSchema>>;
export type AssetData = Omit<InferRawDocTypeFromSchema<typeof assetSchema>, "_id">;

/** What a caller supplies; everything else is a schema default or a timestamp. */
export type NewAsset = Pick<AssetData, "userId" | "storageKey" | "kind">;
