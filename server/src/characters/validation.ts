import {
  createCharacterBodySchema,
  objectIdString,
  renameCharacterBodySchema,
} from "@creator/shared";
import { z } from "zod";
import { emptyObject } from "../utils/validators.js";

const idParams = z.object({ id: objectIdString }).strict();

export const validation = {
  list: { params: emptyObject, body: z.object({}), query: z.object({}) },
  create: { params: emptyObject, body: createCharacterBodySchema, query: z.object({}) },
  rename: { params: idParams, body: renameCharacterBodySchema, query: z.object({}) },
  regenerate: { params: idParams, body: z.object({}), query: z.object({}) },
  remove: { params: idParams, body: z.object({}), query: z.object({}) },
};
