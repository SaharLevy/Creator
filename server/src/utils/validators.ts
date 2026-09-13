import { z } from "zod";

/**
 * Server-only building blocks for `validation.ts` files. Anything the client
 * also needs (`objectIdString`, enums) lives in `@creator/shared` instead.
 */

export const emptyObject = z.object({}).strict();

/** `?page=2&limit=50`. Strings in, numbers out — query values are always strings. */
export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type PaginationQuery = z.infer<typeof paginationQuery>;
