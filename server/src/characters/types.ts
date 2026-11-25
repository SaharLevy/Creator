import type { HydratedDocument, InferRawDocTypeFromSchema, InferSchemaType, Types } from "mongoose";
import type { characterSchema } from "./model.js";

export type { Character as CharacterResponse, CharacterStatus } from "@creator/shared";

export type CharacterDoc = HydratedDocument<InferSchemaType<typeof characterSchema>>;
export type CharacterData = Omit<InferRawDocTypeFromSchema<typeof characterSchema>, "_id">;

/** What the repo writes on create; `status`, `sheetKeys` and `generation` are schema defaults. */
export type NewCharacter = Pick<CharacterData, "userId" | "label" | "assetIds" | "consent">;

/** What a caller asks for. `consentVersion` is checked against the server's current text. */
export interface CreateCharacterInput {
  label: string;
  assetIds: Types.ObjectId[];
  consentVersion: string;
}

/** Other photos for a regenerate, with consent given again. */
export type NewPhotosInput = Pick<CreateCharacterInput, "assetIds" | "consentVersion">;

/** What a regenerate with new photos writes along with the claim: never photos without consent. */
export type SheetClaimUpdate = Pick<CharacterData, "assetIds" | "consent">;
