/**
 * The wall between the app and the AI vendor. Everything outside
 * `server/src/video/` speaks these types and nothing else; the adapter behind
 * `provider` absorbs endpoint names, parameter spellings, webhook signing and
 * billing quirks. Two vendors fell through before this file existed — the
 * next one costs a new adapter, not a rewrite.
 *
 * Only one adapter today (`fal.ts`: Wan 3.0 for video, gpt-image-2.5 for
 * sheets, both on fal). `VIDEO_PROVIDER` picks it; `fake.ts` is what tests
 * and dry runs use.
 */

import { z } from "zod";

/**
 * Every adapter there is. `VIDEO_PROVIDER` must be one, and a job records
 * which one it was submitted on. A new vendor is a new entry here plus its
 * adapter. Server-only: vendor names never go in `shared/`.
 */
export const providerNameSchema = z.enum(["fal-wan", "fake"]);
export type ProviderName = z.infer<typeof providerNameSchema>;

export type Resolution = "480p" | "720p" | "1080p";
export type AspectRatio = "9:16" | "16:9" | "1:1";

/**
 * One render: edit Video 1 so the person in Image 1..N replaces the
 * placeholder. `prompt` is already built — every `Image n` in it refers to
 * `referenceImageUrls[n-1]`, so the caller assembles the list first and the
 * prompt second. `durationSeconds` is the template's authored length; never
 * "let the model decide", because every overlay timing is written against it.
 */
export interface EditRequest {
  sourceVideoUrl: string;
  referenceImageUrls: string[];
  prompt: string;
  durationSeconds: number;
  resolution: Resolution;
  aspectRatio: AspectRatio;
  audio: boolean;
  seed: number | null;
  vendorOptions?: Record<string, unknown>;
}

/** The character sheet: the user's photos in, one four-panel image out. */
export interface SheetRequest {
  photoUrls: string[];
  prompt: string;
  size: { width: number; height: number };
  quality: SheetQuality;
}

/**
 * How a submitted job is addressed afterwards. fal scopes request ids to an
 * endpoint, so the id alone is not enough to ask about it — `model` is the
 * endpoint it was submitted to, and it is stored on the render step.
 */
export interface JobRef {
  providerJobId: string;
  model: string;
}

export interface Submitted extends JobRef {
  estimatedCostUsd: number;
}

/**
 * Where a vendor request stands, and what a finished one produced. Enums so
 * code outside `video/` compares against `jobStateSchema.enum.done`, never a
 * string; adapters inside `video/` may write the literals.
 */
export const jobStateSchema = z.enum(["pending", "running", "done", "failed"]);
export type JobState = z.infer<typeof jobStateSchema>;
export const resultKindSchema = z.enum(["video", "image"]);

/** The image model's quality tiers; the price differs per tier. */
export const sheetQualitySchema = z.enum(["low", "medium", "high", "xhigh", "max"]);
export type SheetQuality = z.infer<typeof sheetQualitySchema>;

export interface VideoResult {
  state: "done";
  kind: "video";
  url: string;
  durationSeconds: number | null;
  actualPrompt: string | null;
  billableUnits: number | null;
}

export interface ImageResult {
  state: "done";
  kind: "image";
  url: string;
  billableUnits: number | null;
}

export type JobStatus =
  | { state: "pending" }
  | { state: "running" }
  | VideoResult
  | ImageResult
  | { state: "failed"; reason: string; refused: boolean; billable: boolean };

/**
 * What a verified webhook delivery says. `payload` is the vendor's raw
 * result for the step's `model`; `getStatus` is the one place that knows how
 * to read it, so the webhook handler stores the ref and enqueues — it never
 * interprets the body itself.
 */
export interface WebhookEvent {
  providerJobId: string;
  ok: boolean;
  error: string | null;
}

export interface VideoProvider {
  readonly name: ProviderName;
  submitEdit(req: EditRequest, webhookUrl: string | null): Promise<Submitted>;
  submitSheet(req: SheetRequest, webhookUrl: string | null): Promise<Submitted>;
  /**
   * `failed` means the render failed. When the status can't be read at all
   * (network, rate limit, vendor 5xx) this throws instead, and the caller
   * tries again later.
   */
  getStatus(ref: JobRef): Promise<JobStatus>;
  /** Returns the event when the signature checks out, null when it does not. */
  verifyWebhook(
    rawBody: Buffer,
    headers: Record<string, string | undefined>
  ): Promise<WebhookEvent | null>;
  estimateCostUsd(req: EditRequest | SheetRequest): number;
}
