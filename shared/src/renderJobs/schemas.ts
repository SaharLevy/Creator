import { z } from "zod";
import { isoDateString, nullableIsoDateString, objectIdString } from "../common/schemas.js";

/** A sheet job and a render job cost different amounts and fail differently. */
export const renderJobKindSchema = z.enum(["sheet", "render"]);
export type RenderJobKind = z.infer<typeof renderJobKindSchema>;

/** Mirrors the vendor's own terminal states, so a webhook maps across with no translation layer. */
export const renderJobStatusSchema = z.enum([
  "queued",
  "processing",
  "completed",
  "failed",
  "nsfw",
  "canceled",
]);
export type RenderJobStatus = z.infer<typeof renderJobStatusSchema>;

/**
 * Only `nsfw` and `vendor_failed` come from the vendor; the rest are ours.
 * The user-facing difference is the whole point — "your photo was rejected"
 * is actionable and "we're retrying, no charge" is reassuring, where a bare
 * "failed" makes all three a support email. `stalled` is work that never
 * started or was interrupted mid-submit; it is failed rather than retried
 * so nothing is paid for twice. `collect_failed` is the vendor delivering
 * and billing, then our side (download, storage) failing on
 * every retry: like `ffmpeg_error`, the paid call succeeded.
 */
export const failureCodeSchema = z.enum([
  "nsfw",
  "vendor_failed",
  "vendor_timeout",
  "asset_missing",
  "ffmpeg_error",
  "collect_failed",
  "insufficient_credits",
  "duration_mismatch",
  "stalled",
]);
export type FailureCode = z.infer<typeof failureCodeSchema>;

/**
 * What `GET /api/projects/:id/status` returns. The job document itself has no
 * public routes; this is the projection of it that reaches the browser, and
 * it deliberately omits `failureDetail` — the raw vendor message is for
 * debugging, not for the user.
 */
export const renderJobStatusResponseSchema = z.object({
  jobId: objectIdString,
  kind: renderJobKindSchema,
  status: renderJobStatusSchema,
  failureCode: failureCodeSchema.nullable(),
  startedAt: nullableIsoDateString,
  finishedAt: nullableIsoDateString,
  createdAt: isoDateString,
});
export type RenderJobStatusResponse = z.infer<typeof renderJobStatusResponseSchema>;
