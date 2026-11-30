import { z } from "zod";
import { emptyObject } from "../utils/validators.js";

export const validation = {
  listPacks: { params: emptyObject, body: z.object({}), query: z.object({}) },
  createCheckoutSession: {
    params: emptyObject,
    body: z.object({ packId: z.string().min(1) }),
    query: z.object({}),
  },
};
