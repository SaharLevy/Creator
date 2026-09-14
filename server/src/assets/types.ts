import type { HydratedDocument, InferSchemaType } from "mongoose";
import type { assetSchema } from "./model.js";

export type { Asset as AssetResponse, AssetAngle, AssetKind } from "@creator/shared";

export type AssetDoc = HydratedDocument<InferSchemaType<typeof assetSchema>>;
export type AssetData = InferSchemaType<typeof assetSchema>;
