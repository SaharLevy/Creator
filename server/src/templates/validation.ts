import { z } from "zod";
import { emptyObject, paginationQuery } from "../utils/validators.js";

export const validation = {
  listLive: { params: emptyObject, body: z.object({}), query: paginationQuery },
  findFeatured: { params: emptyObject, body: z.object({}), query: z.object({}) },
  findLiveBySlug: {
    params: z.object({ slug: z.string().min(1) }).strict(),
    body: z.object({}),
    query: z.object({}),
  },
};
