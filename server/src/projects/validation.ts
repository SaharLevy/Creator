import { createProjectBodySchema, objectIdString, updateOverlayBodySchema } from "@creator/shared";
import { z } from "zod";
import { emptyObject } from "../utils/validators.js";

const idParams = z.object({ id: objectIdString }).strict();
const none = { body: z.object({}), query: z.object({}) };

export const validation = {
  list: { params: emptyObject, ...none },
  create: { params: emptyObject, body: createProjectBodySchema, query: z.object({}) },
  get: { params: idParams, ...none },
  updateFieldValues: {
    params: idParams,
    body: z.object({ fieldValues: z.record(z.string(), z.string()) }),
    query: z.object({}),
  },
  render: { params: idParams, ...none },
  updateOverlay: { params: idParams, body: updateOverlayBodySchema, query: z.object({}) },
  status: { params: idParams, ...none },
  download: { params: idParams, ...none },
  remove: { params: idParams, ...none },
  share: { params: z.object({ slug: z.string().min(1) }).strict(), ...none },
};
