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
 * Every error the server raises on purpose. The client switches on these,
 * so a code is never renamed once shipped; its human message lives on the
 * server (`utils/errorMessages.ts`) and can change freely. `internal` is the
 * generic 500 that hides anything unexpected. `render_job_not_found` reaches
 * the client only from a project's status before its first render;
 * `render_step_not_found` only reaches the worker's logs. `rate_limited`
 * and the like are for routes still being built.
 */
export const errorCodeSchema = z.enum([
  "internal",
  "validation_failed",
  "unauthorized",
  "forbidden",
  "rate_limited",
  "insufficient_credits",
  "bad_signature",
  "asset_not_found",
  "character_not_found",
  "project_not_found",
  "template_not_found",
  "render_job_not_found",
  "render_step_not_found",
  "consent_outdated",
  "not_enough_photos",
  "sheet_in_progress",
  "field_required",
  "field_too_long",
  "character_not_ready",
  "render_in_progress",
  "email_taken",
  "bad_credentials",
  "asset_in_use",
  "upload_missing",
  "project_rendered",
  "export_not_ready",
  "field_unknown",
  "diegetic_change",
]);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

/**
 * What every non-2xx response looks like. `code` is the stable string the
 * client switches on (`insufficient_credits`); `message` is for humans and
 * may change. `details` says which field or value the error is about, one
 * line each.
 */
export const errorResponseSchema = z.object({
  message: z.string(),
  code: errorCodeSchema,
  details: z.array(z.string()).optional(),
});
export type ErrorResponse = z.infer<typeof errorResponseSchema>;
