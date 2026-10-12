import { z } from "zod";

/**
 * Building blocks shared by every model.
 *
 * This package describes the API response shape, not the Mongo document —
 * after `res.json()` an ObjectId is a hex string and a Date is an ISO string.
 * The Mongoose schemas in `server/src/<model>/model.ts` are written separately.
 */

/**
 * An id as it crosses the API: a 24-char hex string, branded so a random
 * string can't be passed where an id is expected. Still a plain string at
 * run time. The server turns it into `Types.ObjectId` in `utils/validators.ts`.
 */
export const objectIdString = z
  .string()
  .regex(/^[0-9a-f]{24}$/, "expected an ObjectId string")
  .brand<"ObjectId">();
export type ObjectIdString = z.infer<typeof objectIdString>;

export const isoDateString = z.iso.datetime();

export const nullableIsoDateString = isoDateString.nullable();

/**
 * Enum'd so `'Wedding'`, `'weddings'` and `'wedding '` cannot break the
 * gallery filter. `fun` is for templates that are just a scene worth being
 * in — the honey floor — with no occasion behind them.
 */
export const occasionSchema = z.enum([
  "christmas",
  "birthday",
  "wedding",
  "engagement",
  "anniversary",
  "fun",
]);
export type Occasion = z.infer<typeof occasionSchema>;

/** A storage path, never a URL. Links are built at the point of use. */
export const storageKeySchema = z.string().min(1);

/**
 * What every non-2xx response looks like. `code` is the stable string the
 * client switches on (`insufficient_credits`); `message` is for humans and
 * may change. `details` is one line per failed field on a 400.
 */
export const errorResponseSchema = z.object({
  message: z.string(),
  code: z.string(),
  details: z.array(z.string()).optional(),
});
export type ErrorResponse = z.infer<typeof errorResponseSchema>;
