import type { HydratedDocument, InferSchemaType } from "mongoose";
import type { characterSchema } from "./model.js";

export type { Character as CharacterResponse, CharacterStatus } from "@creator/shared";

export type CharacterDoc = HydratedDocument<InferSchemaType<typeof characterSchema>>;
export type CharacterData = InferSchemaType<typeof characterSchema>;
