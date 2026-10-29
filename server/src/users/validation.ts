import { loginBodySchema, registerBodySchema } from "@creator/shared";
import { z } from "zod";
import { emptyObject } from "../utils/validators.js";

export const validation = {
  register: { params: emptyObject, body: registerBodySchema, query: z.object({}) },
  login: { params: emptyObject, body: loginBodySchema, query: z.object({}) },
  logout: { params: emptyObject, body: z.object({}), query: z.object({}) },
  me: { params: emptyObject, body: z.object({}), query: z.object({}) },
};
