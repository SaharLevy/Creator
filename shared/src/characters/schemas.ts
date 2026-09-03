import { z } from 'zod';
import { isoDateString, nullableIsoDateString, objectIdString } from '../common/schemas.js';

/**
 * Sheet generation is a paid, slow, asynchronous call, so a character is not
 * usable until it lands. `rejected` is the image model refusing the source
 * photos — a different conversation with the user than `failed`.
 */
export const characterStatusSchema = z.enum(['pending', 'ready', 'rejected', 'failed']);
export type CharacterStatus = z.infer<typeof characterStatusSchema>;

/**
 * Captured before any upload is accepted. The exact wording is stored rather
 * than a boolean, because a boolean says nothing about what was agreed to
 * when someone disputes it eighteen months later.
 */
export const consentSchema = z.object({
  acceptedAt: isoDateString,
  wording: z.string().min(1),
});
export type Consent = z.infer<typeof consentSchema>;

/**
 * A named person and their photos. `sheetKeys` is absent here on purpose —
 * the sheet is what goes to the video vendor, and the client has no use for
 * it.
 *
 * `generation` exists because sheets are immutable: regenerating writes a new
 * key and bumps the number, so re-rendering an old project reproduces the same
 * person rather than whoever the model invents this week.
 *
 * Open: whether the user can see their own sheet. They pay for it and get one
 * free redo, so probably yes — in which case a `sheetUrl` goes here, signed and
 * short-lived, never the raw key. Undecided, so unbuilt.
 */
export const characterSchema = z.object({
  _id: objectIdString,
  userId: objectIdString,
  label: z.string().min(1),
  assetIds: z.array(objectIdString),
  photoCount: z.number().int().nonnegative(),
  status: characterStatusSchema,
  generation: z.number().int().positive(),
  consent: consentSchema,
  deletedAt: nullableIsoDateString,
  createdAt: isoDateString,
});
export type Character = z.infer<typeof characterSchema>;

export const characterListSchema = z.array(characterSchema);

/** Three *usable* photos, counted after quality checks rather than at upload. */
export const createCharacterBodySchema = z.object({
  label: z.string().min(1).max(60),
  assetIds: z.array(objectIdString).min(3),
  consentWording: z.string().min(1),
});
export type CreateCharacterBody = z.infer<typeof createCharacterBodySchema>;

export const renameCharacterBodySchema = z.object({
  label: z.string().min(1).max(60),
});
export type RenameCharacterBody = z.infer<typeof renameCharacterBodySchema>;
