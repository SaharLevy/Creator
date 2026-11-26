import { z } from "zod";
import { isoDateString, nullableIsoDateString, objectIdString } from "../common/schemas.js";

/**
 * Sheet generation is a paid, slow, asynchronous call, so a character is not
 * usable until it lands. `rejected` is the image model refusing the source
 * photos — a different conversation with the user than `failed`.
 */
export const characterStatusSchema = z.enum(["pending", "ready", "rejected", "failed"]);
export type CharacterStatus = z.infer<typeof characterStatusSchema>;

/**
 * The consent text the client shows and the server records. Lives here so
 * the two cannot drift: the client renders `wording`, sends back only
 * `version`, and the server stores its own copy of the wording. A client
 * showing an old text sends an old version, and the server refuses it.
 *
 * PLACEHOLDER wording until the real copy is written. Changing the text
 * means a new version string, never an edit in place.
 */
export const characterConsent = {
  version: "character-consent-v1",
  wording:
    "I confirm these photos are of me, or of someone who has given me permission to use " +
    "their likeness, and I agree that Creator may use them to generate videos of that person.",
} as const;

/**
 * The exact wording is stored rather than a boolean, because a boolean says
 * nothing about what was agreed to when someone disputes it eighteen months
 * later.
 */
export const consentSchema = z.object({
  version: z.string().min(1),
  wording: z.string().min(1),
  acceptedAt: isoDateString,
});
export type Consent = z.infer<typeof consentSchema>;

/**
 * A named person and their photos. `sheetKeys` is absent here on purpose —
 * the sheet is what goes to the video vendor, and the client has no use for
 * the storage keys.
 *
 * `faceUrl` is the sheet's face panel as a short-lived signed URL: the
 * picture on the character's card (decided 2026-11-26). `null` until the
 * first sheet lands. A character being regenerated keeps showing its current
 * face.
 *
 * `generation` counts sheet versions: a new sheet goes under a new key and
 * bumps it, never overwriting the old files. A re-render always uses the
 * current sheet.
 */
export const characterSchema = z.object({
  _id: objectIdString,
  userId: objectIdString,
  label: z.string().min(1),
  assetIds: z.array(objectIdString),
  status: characterStatusSchema,
  generation: z.number().int().positive(),
  faceUrl: z.url().nullable(),
  consent: consentSchema,
  deletedAt: nullableIsoDateString,
  createdAt: isoDateString,
});
export type Character = z.infer<typeof characterSchema>;

export const characterListSchema = z.array(characterSchema);

/**
 * At least three *usable* photos, counted after quality checks rather than at
 * upload, so the server checks the minimum again. The maximum is a product
 * limit, refused here rather than at the sheet vendor after a 202.
 */
export const MIN_USABLE_PHOTOS = 3;

/**
 * Every sheet is charged, a redo included (decided 2026-09-25). One credit
 * sells for $0.50 (decided 2026-11-23), about 3.6× the ~$0.14 call. Whether
 * the first sheet is free is still open. Here, not in the server, so the
 * client can say what a button costs; the server charges from this same
 * value.
 */
export const SHEET_COST_CREDITS = 1;
export const MAX_PHOTOS = 10;

export const createCharacterBodySchema = z.object({
  label: z.string().min(1).max(60),
  assetIds: z.array(objectIdString).min(MIN_USABLE_PHOTOS).max(MAX_PHOTOS),
  consentVersion: z.string().min(1),
});
export type CreateCharacterBody = z.infer<typeof createCharacterBodySchema>;

/**
 * Other photos for a character, the way out of `rejected`. They may be of
 * another person, so they carry consent again, the same as at creation.
 */
export const newPhotosSchema = createCharacterBodySchema.pick({
  assetIds: true,
  consentVersion: true,
});

/** No `newPhotos`: a new sheet from the same photos. */
export const regenerateSheetBodySchema = z.object({
  newPhotos: newPhotosSchema.optional(),
});
export type RegenerateSheetBody = z.infer<typeof regenerateSheetBodySchema>;

export const renameCharacterBodySchema = z.object({
  label: z.string().min(1).max(60),
});
export type RenameCharacterBody = z.infer<typeof renameCharacterBodySchema>;
