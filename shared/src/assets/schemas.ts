import { z } from "zod";
import { isoDateString, objectIdString, storageKeySchema } from "../common/schemas.js";

export const assetKindSchema = z.enum(["face", "fullBody", "object", "scene"]);
export type AssetKind = z.infer<typeof assetKindSchema>;

/** Filled in from Rekognition's yaw reading, so a spread of angles can be checked. */
export const assetAngleSchema = z.enum(["front", "semiProfile", "profile", "couple"]);
export type AssetAngle = z.infer<typeof assetAngleSchema>;

export const moderationStatusSchema = z.enum(["pending", "ok", "blocked"]);
export type ModerationStatus = z.infer<typeof moderationStatusSchema>;

/** Stored rather than recalculated, so the UI can still say *why* a photo failed months later. */
export const qualityChecksSchema = z.object({
  sharpness: z.number().nullable(),
  brightness: z.number().nullable(),
  faceCount: z.number().int().nonnegative().nullable(),
  eyesOpen: z.boolean().nullable(),
  sunglasses: z.boolean().nullable(),
  passed: z.boolean(),
  failureReasons: z.array(z.string()),
});
export type QualityChecks = z.infer<typeof qualityChecksSchema>;

export const assetSchema = z.object({
  _id: objectIdString,
  userId: objectIdString,
  storageKey: storageKeySchema,
  kind: assetKindSchema,
  angle: assetAngleSchema.nullable(),
  qualityChecks: qualityChecksSchema.nullable(),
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
  filename: z.string().min(1),
  contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  kind: assetKindSchema,
});
export type UploadUrlBody = z.infer<typeof uploadUrlBodySchema>;

export const uploadUrlResponseSchema = z.object({
  assetId: objectIdString,
  uploadUrl: z.url(),
  storageKey: storageKeySchema,
  expiresAt: isoDateString,
});
export type UploadUrlResponse = z.infer<typeof uploadUrlResponseSchema>;
