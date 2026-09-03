import { z } from 'zod';

/**
 * Building blocks shared by every model.
 *
 * This package describes the API response shape, not the Mongo document —
 * after `res.json()` an ObjectId is a hex string and a Date is an ISO string.
 * The Mongoose schemas in `server/src/<model>/model.ts` are written separately.
 */

export const objectIdString = z.string().regex(/^[0-9a-f]{24}$/, 'expected an ObjectId string');

export const isoDateString = z.iso.datetime();

export const nullableIsoDateString = isoDateString.nullable();

/** Enum'd so `'Wedding'`, `'weddings'` and `'wedding '` cannot break the gallery filter. */
export const occasionSchema = z.enum(['wedding', 'engagement', 'anniversary', 'birthday']);
export type Occasion = z.infer<typeof occasionSchema>;

/** A storage path, never a URL. Links are built at the point of use. */
export const storageKeySchema = z.string().min(1);

export const errorResponseSchema = z.object({
  message: z.string(),
  code: z.string().optional(),
});
export type ErrorResponse = z.infer<typeof errorResponseSchema>;
