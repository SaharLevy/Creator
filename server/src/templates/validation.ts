import { z } from "zod";
import { emptyObject } from "../utils/validators.js";

export const validation = {
  list: { params: emptyObject, body: z.object({}), query: z.object({}) },
  getBySlug: {
    params: z.object({ slug: z.string().min(1) }).strict(),
    body: z.object({}),
    query: z.object({}),
  },
};
