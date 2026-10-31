import { uploadUrlBodySchema } from "@creator/shared";
import { z } from "zod";
import { emptyObject, idParams } from "../utils/validators.js";

export const validation = {
  requestUpload: { params: emptyObject, body: uploadUrlBodySchema, query: z.object({}) },
  receiveUpload: {
    params: z.object({ token: z.string().min(1) }).strict(),
    body: z.instanceof(Buffer).refine((bytes) => bytes.length > 0, "Empty upload"),
    query: z.object({}),
  },
  confirm: { params: idParams, body: z.object({}), query: z.object({}) },
  deleteAsset: { params: idParams, body: z.object({}), query: z.object({}) },
};
