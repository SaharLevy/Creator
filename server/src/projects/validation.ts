import {
  createProjectBodySchema,
  requestRenderBodySchema,
  updateOverlayBodySchema,
  updateProjectBodySchema,
} from "@creator/shared";
import { z } from "zod";
import {
  emptyObject,
  idParams,
  objectId,
  paginationQuery,
  tokenParams,
} from "../utils/validators.js";

export const validation = {
  listByUser: { params: emptyObject, body: z.object({}), query: paginationQuery },
  create: {
    params: emptyObject,
    body: createProjectBodySchema.extend({
      templateId: objectId,
      characterIds: z.array(objectId).min(1),
    }),
    query: z.object({}),
  },
  findById: { params: idParams, body: z.object({}), query: z.object({}) },
  updateFieldValues: { params: idParams, body: updateProjectBodySchema, query: z.object({}) },
  requestRender: { params: idParams, body: requestRenderBodySchema, query: z.object({}) },
  updateOverlay: { params: idParams, body: updateOverlayBodySchema, query: z.object({}) },
  findLatestByProject: { params: idParams, body: z.object({}), query: z.object({}) },
  downloadUrl: { params: idParams, body: z.object({}), query: z.object({}) },
  deleteProject: { params: idParams, body: z.object({}), query: z.object({}) },
  findByShareSlug: {
    params: z.object({ slug: z.string().min(1).max(100) }).strict(),
    body: z.object({}),
    query: z.object({}),
  },
  fileFor: { params: tokenParams, body: z.object({}), query: z.object({}) },
};
