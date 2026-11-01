import { objectIdString } from "@creator/shared";
import { Types } from "mongoose";
import { z } from "zod";

/**
 * Server-only building blocks for `validation.ts` files. Anything the client
 * also needs (`objectIdString`, enums) lives in `@creator/shared` instead.
 */

export const emptyObject = z.object({}).strict();

/**
 * The one place a request string becomes an id. Validated by shared's
 * `objectIdString`, so a bad id is a 400, then turned into `Types.ObjectId`,
 * so every manager and repo past `validate()` sees a single id type.
 */
export const objectId = objectIdString.transform((s) => new Types.ObjectId(s));

/** `/:id` routes. */
export const idParams = z.object({ id: objectId }).strict();

/** `/:token` routes: the dev stand-ins for R2's presigned URLs. */
export const tokenParams = z.object({ token: z.string().min(1) }).strict();

/** `?page=2&limit=50`. Strings in, numbers out — query values are always strings. */
export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type PaginationQuery = z.infer<typeof paginationQuery>;
