import { z } from "zod";
import { isoDateString, objectIdString } from "../common/schemas.js";

export const moderationStatusSchema = z.enum(["pending", "ok", "blocked"]);
export type ModerationStatus = z.infer<typeof moderationStatusSchema>;

/**
 * `qualityPassed` is the one thing the product decides on: a photo is usable
 * or it is not. The quality check's thresholds are ours and live in code;
 * its raw scores are not stored. `null` means not checked yet. `storageKey`
 * stays on the server, like a character's `sheetKeys`: the client has no use
 * for a storage path.
 */
export const assetSchema = z.object({
  _id: objectIdString,
  userId: objectIdString,
  qualityPassed: z.boolean().nullable(),
  moderation: moderationStatusSchema,
  createdAt: isoDateString,
});
export type Asset = z.infer<typeof assetSchema>;

/**
 * Upload is two calls. This one returns a presigned URL the browser posts the
 * file to directly, so photo bytes never pass through the API. The second,
 * `POST /assets/:id/confirm`, is where quality checks and moderation get
 * queued — a file that has not finished arriving cannot be inspected.
 */
export const uploadUrlBodySchema = z.object({
  contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
});
export type UploadUrlBody = z.infer<typeof uploadUrlBodySchema>;

export const uploadUrlResponseSchema = z.object({
  assetId: objectIdString,
  uploadUrl: z.url(),
  expiresAt: isoDateString,
});
export type UploadUrlResponse = z.infer<typeof uploadUrlResponseSchema>;
