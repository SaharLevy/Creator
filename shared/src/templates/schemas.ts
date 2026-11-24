import { z } from "zod";
import { isoDateString, objectIdString, occasionSchema } from "../common/schemas.js";

export const templateStatusSchema = z.enum(["draft", "live", "retired"]);
export type TemplateStatus = z.infer<typeof templateStatusSchema>;

export const resolutionSchema = z.enum(["480p", "720p", "1080p"]);
export type Resolution = z.infer<typeof resolutionSchema>;

/** Sent to the vendor explicitly; `adaptive` exists but lets the model guess. */
export const aspectRatioSchema = z.enum(["9:16", "16:9", "1:1"]);
export type AspectRatio = z.infer<typeof aspectRatioSchema>;

/**
 * `overlay` text is drawn by FFmpeg over the finished master — free, and
 * changeable forever. `diegetic` text is an object inside the world that the
 * model renders, so changing it costs a render. This flag drives the price,
 * the UI warning and the 409 on `PATCH /projects/:id/overlay`.
 */
export const fieldKindSchema = z.enum(["overlay", "diegetic"]);
export type FieldKind = z.infer<typeof fieldKindSchema>;

export const fieldInputTypeSchema = z.enum(["text", "date"]);
export type FieldInputType = z.infer<typeof fieldInputTypeSchema>;

/**
 * One blank the user fills in. `key` matches a key in the project's
 * `fieldValues`; that is how an answer finds its question.
 *
 * On a diegetic field `maxLength` is a quality rule rather than politeness —
 * long text comes back from the model as mush.
 */
export const templateFieldSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  kind: fieldKindSchema,
  inputType: fieldInputTypeSchema,
  maxLength: z.number().int().positive(),
  required: z.boolean(),
});
export type TemplateField = z.infer<typeof templateFieldSchema>;

/**
 * What `GET /api/templates/:slug` returns.
 *
 * `pipeline` and `sourceVideoKey` are absent by design: the prompts are the
 * product and the source footage *is* the template. The client needs
 * `fieldSchema` to build its form and `previewUrl` to play the watermarked
 * sample, and never needs to know how the video is made. The manager strips
 * them, so every caller gets the same treatment.
 *
 * The three URLs are signed and expire after an hour, like a project's
 * `posterUrl`; storage keys never leave the server.
 */
export const templateSchema = z.object({
  _id: objectIdString,
  slug: z.string().min(1),
  title: z.string().min(1),
  version: z.number().int().positive(),
  occasions: z.array(occasionSchema).min(1),
  previewUrl: z.url(),
  posterUrl: z.url(),
  heroImageUrl: z.url().nullable(),
  status: templateStatusSchema,
  costCredits: z.number().int().positive(),
  durationSeconds: z.number().int().min(4).max(30),
  resolution: resolutionSchema,
  fieldSchema: z.array(templateFieldSchema),
  createdAt: isoDateString,
});
export type Template = z.infer<typeof templateSchema>;

export const templateListSchema = z.array(templateSchema);
