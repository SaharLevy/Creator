import { objectIdString, uploadUrlBodySchema } from "@creator/shared";
import { z } from "zod";
import { emptyObject } from "../utils/validators.js";

const idParams = z.object({ id: objectIdString }).strict();

export const validation = {
  uploadUrl: { params: emptyObject, body: uploadUrlBodySchema, query: z.object({}) },
  receiveUpload: { params: idParams, body: z.instanceof(Buffer), query: z.object({}) },
  confirm: { params: idParams, body: z.object({}), query: z.object({}) },
  remove: { params: idParams, body: z.object({}), query: z.object({}) },
};
