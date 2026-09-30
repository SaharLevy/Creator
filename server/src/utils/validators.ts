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

/** `?page=2&limit=50`. Strings in, numbers out — query values are always strings. */
export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type PaginationQuery = z.infer<typeof paginationQuery>;
