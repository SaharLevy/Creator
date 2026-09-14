import type { HydratedDocument, InferRawDocTypeFromSchema, InferSchemaType } from "mongoose";
import type { userSchema } from "./model.js";

export type { User as UserResponse } from "@creator/shared";

export type UserDoc = HydratedDocument<InferSchemaType<typeof userSchema>>;
export type UserData = Omit<InferRawDocTypeFromSchema<typeof userSchema>, "_id">;
