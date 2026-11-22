import { z } from "zod";
import { emptyObject } from "../utils/validators.js";

export const validation = {
  grant: { params: emptyObject, body: emptyObject, query: z.object({}) },
};
