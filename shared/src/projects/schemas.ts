import { z } from "zod";
import { isoDateString, objectIdString } from "../common/schemas.js";
import { failureCodeSchema } from "../renderJobs/schemas.js";

export const projectStatusSchema = z.enum(["draft", "rendering", "complete", "failed"]);
export type ProjectStatus = z.infer<typeof projectStatusSchema>;

export const overlayPositionSchema = z.enum(["upper-third", "centre", "lower-third"]);
export type OverlayPosition = z.infer<typeof overlayPositionSchema>;

/**
 * The fonts the overlay can draw, one per file in `server/fonts/`. Keys name
 * the family, not the look: the client's "Classic" or "Script" labels can
 * change without touching stored projects.
 */
export const overlayFontSchema = z.enum(["playfair", "great-vibes", "montserrat", "bebas-neue"]);
export type OverlayFont = z.infer<typeof overlayFontSchema>;

/**
 * How the free text layer looks. Change anything here and FFmpeg redraws
 * over the existing master — no AI, no vendor slot, no charge, about two
 * seconds. The words are not here: they are the project's `fieldValues`,
 * placed on lines by the template's `lineFields`, so the text lives in one
 * place.
 *
 * `showAt` becomes an FFmpeg `enable='gte(t,N)'` clause so the text appears
 * once the camera has settled. It is set per template, against footage whose
 * authored length is known.
 */
export const overlayConfigSchema = z.object({
  font: overlayFontSchema,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  position: overlayPositionSchema,
  showAt: z.number().nonnegative(),
});
export type OverlayConfig = z.infer<typeof overlayConfigSchema>;

/** The user's answers, keyed by the template's `fieldSchema[].key`. */
export const fieldValuesSchema = z.record(z.string(), z.string());
export type FieldValues = z.infer<typeof fieldValuesSchema>;

/**
 * One couple's video — the thing they own and the thing the projects page
 * lists.
 *
 * `masterKey`, `exportKey` and `pipelineSnapshot` are absent: the master is
 * never shown, and the snapshot is a server-side reproducibility record.
 * The export and its poster go out as short-lived signed URLs, never their
 * storage keys: `videoUrl` plays on the owner's video page and
 * `GET /:id/download` saves the file. Both are null until the first render
 * finishes.
 *
 * `characterIds` order is load-bearing — the prompt refers to `{{face:0}}`,
 * `{{face:1}}` positionally.
 *
 * `shareSlug` lives on the project rather than the job, so re-rendering does
 * not break a link already sent to 200 guests.
 */
export const projectSchema = z.object({
  _id: objectIdString,
  userId: objectIdString,
  templateId: objectIdString,
  templateVersion: z.number().int().positive(),
  characterIds: z.array(objectIdString).min(1),
  fieldValues: fieldValuesSchema,
  overlayConfig: overlayConfigSchema.nullable(),
  posterUrl: z.url().nullable(),
  videoUrl: z.url().nullable(),
  shareSlug: z.string().min(1),
  status: projectStatusSchema,
  failureCode: failureCodeSchema.nullable(),
  createdAt: isoDateString,
  updatedAt: isoDateString,
});
export type Project = z.infer<typeof projectSchema>;

export const projectListSchema = z.array(projectSchema);

export const createProjectBodySchema = z.object({
  templateId: objectIdString,
  characterIds: z.array(objectIdString).min(1),
  fieldValues: fieldValuesSchema,
});
export type CreateProjectBody = z.infer<typeof createProjectBodySchema>;

/** The answers, editable until the first render bakes them in. */
export const updateProjectBodySchema = z.object({
  fieldValues: fieldValuesSchema,
});
export type UpdateProjectBody = z.infer<typeof updateProjectBodySchema>;

/**
 * The paid button. `fieldValues` is how an answer changes once the video
 * exists: a `diegetic` field is drawn by the model, so its new value is saved
 * only together with the render that pays for it. `overlayConfig` is the
 * look the text is drawn in on the new video, saved in the same write, so a
 * new font picked with a new note isn't lost. Left out, either keeps what is
 * stored.
 */
export const requestRenderBodySchema = z.object({
  fieldValues: fieldValuesSchema.optional(),
  overlayConfig: overlayConfigSchema.optional(),
});
export type RequestRenderBody = z.infer<typeof requestRenderBodySchema>;

/**
 * The free path. If the request changes a field marked `diegetic` on a
 * project that already has a video, the server answers 409 `diegetic_change`
 * and the client sends the answers to `/render` instead. That rule is
 * enforced on the server and never in React — a free-versus-paid boundary
 * living only in the frontend is one anyone can step over with curl.
 */
export const updateOverlayBodySchema = z.object({
  overlayConfig: overlayConfigSchema,
  fieldValues: fieldValuesSchema.optional(),
});
export type UpdateOverlayBody = z.infer<typeof updateOverlayBodySchema>;

/** What the share page and its Open Graph tags are built from. */
export const publicProjectSchema = z.object({
  shareSlug: z.string().min(1),
  templateTitle: z.string().min(1),
  line1: z.string(),
  line2: z.string(),
  posterUrl: z.url(),
  videoUrl: z.url(),
  createdAt: isoDateString,
});
export type PublicProject = z.infer<typeof publicProjectSchema>;
