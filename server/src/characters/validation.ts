import {
  createCharacterBodySchema,
  MAX_PHOTOS,
  MIN_USABLE_PHOTOS,
  newPhotosSchema,
  regenerateSheetBodySchema,
  renameCharacterBodySchema,
} from "@creator/shared";
import { z } from "zod";
import { emptyObject, idParams, objectId, paginationQuery } from "../utils/validators.js";

const assetIds = z.array(objectId).min(MIN_USABLE_PHOTOS).max(MAX_PHOTOS);

export const validation = {
  listByUser: { params: emptyObject, body: z.object({}), query: paginationQuery },
  create: {
    params: emptyObject,
    body: createCharacterBodySchema.extend({ assetIds }),
    query: z.object({}),
  },
  rename: { params: idParams, body: renameCharacterBodySchema, query: z.object({}) },
  regenerateSheet: {
    params: idParams,
    body: regenerateSheetBodySchema.extend({
      newPhotos: newPhotosSchema.extend({ assetIds }).optional(),
    }),
    query: z.object({}),
  },
  deleteCharacter: { params: idParams, body: z.object({}), query: z.object({}) },
};
