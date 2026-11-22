import { z } from "zod";
import { emptyObject } from "../utils/validators.js";

export const validation = {
  grant: { params: emptyObject, body: z.object({}).strict(), query: z.object({}) },
};
