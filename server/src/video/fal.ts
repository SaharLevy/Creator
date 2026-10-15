import { createHash, createPublicKey, verify as verifySignature } from "node:crypto";
import { openAsBlob } from "node:fs";
import { fileURLToPath } from "node:url";
import { ApiError, createFalClient, ValidationError } from "@fal-ai/client";
import {
  type EditRequest,
  type JobRef,
  type JobStatus,
  providerNameSchema,
  type SheetRequest,
  type Submitted,
  type VideoProvider,
  type WebhookEvent,
} from "./provider.js";

/**
 * fal is the gateway, Wan 3.0 the video model, gpt-image-2.5 the sheet
 * model — one key, one SDK. This is the only file in the repo that imports
 * `@fal-ai/client`. Everything it knows about endpoint names, parameter
 * spellings, prices, billing headers and webhook signing stays in here.
 *
 * Prices are per second of output (prime tier) and per sheet at `high`,
 * as published 2026-09-13. They are estimates for the credit reservation;
 * the billed amount comes back as `x-fal-billable-units` and is recorded
 * on the step.
 */
const WAN_ENDPOINT = "alibaba/wan-3.0-prime/reference-to-video";
const SHEET_ENDPOINT = "openai/gpt-image-2.5/flare/edit";

const WAN_USD_PER_SECOND = { "480p": 0.068, "720p": 0.14, "1080p": 0.28 } as const;
const SHEET_USD = { low: 0.03, medium: 0.06, high: 0.14, xhigh: 0.18, max: 0.4 } as const;

const WAN_REF_IMAGES_MAX = 10;
const WAN_DURATION_MIN = 2;
const WAN_DURATION_MAX = 30;
const SHEET_PHOTOS_MAX = 16;

const JWKS_URL = "https://rest.alpha.fal.ai/.well-known/jwks.json";
const JWKS_TTL_MS = 24 * 60 * 60 * 1000;
const WEBHOOK_MAX_SKEW_SECONDS = 300;

type WanOutput = {
  video?: { url?: string; duration?: number | null };
  seed?: number;
  actual_prompt?: string | null;
};

type SheetOutput = {
  images?: Array<{ url?: string }>;
};

type Jwk = { kty: string; crv: string; kid: string; x: string };

export class FalProvider implements VideoProvider {
  readonly name = providerNameSchema.enum["fal-wan"];

  private readonly credentials: string;
  private jwks: { keys: Jwk[]; fetchedAt: number } | null = null;

  constructor(credentials: string) {
    this.credentials = credentials;
  }

  async submitEdit(req: EditRequest, webhookUrl: string | null): Promise<Submitted> {
    if (req.referenceImageUrls.length === 0 || req.referenceImageUrls.length > WAN_REF_IMAGES_MAX) {
      throw new Error(
        `Wan takes 1-${WAN_REF_IMAGES_MAX} reference images, got ${req.referenceImageUrls.length}.`
      );
    }
    if (
      !Number.isInteger(req.durationSeconds) ||
      req.durationSeconds < WAN_DURATION_MIN ||
      req.durationSeconds > WAN_DURATION_MAX
    ) {
      throw new Error(
        `Wan takes an integer duration ${WAN_DURATION_MIN}-${WAN_DURATION_MAX}s, got ${req.durationSeconds}.`
      );
    }

    const input: Record<string, unknown> = {
      prompt: req.prompt,
      duration: req.durationSeconds,
      resolution: req.resolution,
      aspect_ratio: req.aspectRatio,
      audio: req.audio,
      enable_prompt_expansion: true,
      enable_thinking: false,
      reference_image_urls: await this.reachable(req.referenceImageUrls),
      reference_video_urls: await this.reachable([req.sourceVideoUrl]),
      ...req.vendorOptions,
    };
    if (req.seed !== null) input.seed = req.seed;

    const { request_id } = await this.client().queue.submit(WAN_ENDPOINT, {
      input,
      ...(webhookUrl !== null && { webhookUrl }),
    });
    return {
      providerJobId: request_id,
      model: WAN_ENDPOINT,
      estimatedCostUsd: this.estimateCostUsd(req),
    };
  }

  async submitSheet(req: SheetRequest, webhookUrl: string | null): Promise<Submitted> {
    if (req.photoUrls.length === 0 || req.photoUrls.length > SHEET_PHOTOS_MAX) {
      throw new Error(
        `The sheet model takes 1-${SHEET_PHOTOS_MAX} photos, got ${req.photoUrls.length}.`
      );
    }

    const { request_id } = await this.client().queue.submit(SHEET_ENDPOINT, {
      input: {
        prompt: req.prompt,
        image_urls: await this.reachable(req.photoUrls),
        image_size: req.size,
        quality: req.quality,
        output_format: "png",
        num_images: 1,
        background: "auto",
      },
      ...(webhookUrl !== null && { webhookUrl }),
    });
    return {
      providerJobId: request_id,
      model: SHEET_ENDPOINT,
      estimatedCostUsd: this.estimateCostUsd(req),
    };
  }

  /**
   * Two round trips: `status` says whether it is finished, `result` fetches
   * the output. A refused or failed job reports COMPLETED and then `result`
   * throws — fal has no separate failed state in the queue — so the failure
   * is read off the thrown error. `x-fal-billable-units` rides the `result`
   * response and is captured by handing the client a fetch of our own.
   */
  async getStatus(ref: JobRef): Promise<JobStatus> {
    const status = await this.client().queue.status(ref.model, { requestId: ref.providerJobId });
    if (status.status === "IN_QUEUE") return { state: "pending" };
    if (status.status === "IN_PROGRESS") return { state: "running" };

    let billableUnits: number | null = null;
    const client = this.client(async (input, init) => {
      const response = await fetch(input, init);
      const units = response.headers.get("x-fal-billable-units");
      if (units !== null) billableUnits = Number(units);
      return response;
    });

    let data: unknown;
    try {
      ({ data } = await client.queue.result(ref.model, { requestId: ref.providerJobId }));
    } catch (err) {
      return failureOf(err);
    }

    if (ref.model === SHEET_ENDPOINT) {
      const url = (data as SheetOutput).images?.[0]?.url;
      if (url === undefined) {
        return {
          state: "failed",
          reason: "No image in the response",
          refused: false,
          billable: true,
        };
      }
      return { state: "done", kind: "image", url, billableUnits };
    }

    const out = data as WanOutput;
    const url = out.video?.url;
    if (url === undefined) {
      return {
        state: "failed",
        reason: "No video in the response",
        refused: false,
        billable: true,
      };
    }
    return {
      state: "done",
      kind: "video",
      url,
      durationSeconds: out.video?.duration ?? null,
      actualPrompt: out.actual_prompt ?? null,
      billableUnits,
    };
  }

  /**
   * fal signs each delivery with ED25519 over
   * `request_id \n user_id \n timestamp \n sha256(body)`, hex-encoded in
   * `X-Fal-Webhook-Signature`. The public keys are a JWKS, cached for a day
   * and refetched once when no cached key matches, which is how a rotated
   * key is picked up without a restart. The hash is over the raw bytes, so
   * the route that calls this mounts with `express.raw()`.
   */
  async verifyWebhook(
    rawBody: Buffer,
    headers: Record<string, string | undefined>
  ): Promise<WebhookEvent | null> {
    const requestId = headers["x-fal-webhook-request-id"];
    const userId = headers["x-fal-webhook-user-id"];
    const timestamp = headers["x-fal-webhook-timestamp"];
    const signatureHex = headers["x-fal-webhook-signature"];
    if (!requestId || !userId || !timestamp || !signatureHex) return null;

    const skew = Math.abs(Date.now() / 1000 - Number(timestamp));
    if (!Number.isFinite(skew) || skew > WEBHOOK_MAX_SKEW_SECONDS) return null;

    const message = Buffer.from(
      [requestId, userId, timestamp, createHash("sha256").update(rawBody).digest("hex")].join("\n")
    );
    const signature = Buffer.from(signatureHex, "hex");

    const matches = (keys: Jwk[]): boolean =>
      keys.some((jwk) => {
        try {
          const key = createPublicKey({
            key: { ...jwk, x: jwk.x.replace(/=+$/, "") },
            format: "jwk",
          });
          return verifySignature(null, message, key, signature);
        } catch {
          return false;
        }
      });

    let ok = matches(await this.publicKeys(false));
    if (!ok) ok = matches(await this.publicKeys(true));
    if (!ok) return null;

    const body = JSON.parse(rawBody.toString("utf8")) as {
      request_id: string;
      status: "OK" | "ERROR";
      error?: string;
    };
    return {
      providerJobId: body.request_id,
      ok: body.status === "OK",
      error: body.status === "ERROR" ? (body.error ?? "unknown") : null,
    };
  }

  estimateCostUsd(req: EditRequest | SheetRequest): number {
    if ("durationSeconds" in req) return WAN_USD_PER_SECOND[req.resolution] * req.durationSeconds;
    return SHEET_USD[req.quality];
  }

  /**
   * The vendor fetches inputs over HTTPS. In production those are signed R2
   * URLs and pass straight through. With disk storage in dev they are
   * `file://` URLs, which fal cannot reach — so the bytes are pushed to
   * fal's own temporary storage first, exactly as the spike did, and the
   * URL it hands back is used instead.
   */
  private async reachable(urls: string[]): Promise<string[]> {
    const out: string[] = [];
    for (const url of urls) {
      if (!url.startsWith("file://")) {
        out.push(url);
        continue;
      }
      const path = fileURLToPath(url);
      const blob = await openAsBlob(path, { type: mimeOf(path) });
      out.push(await this.client().storage.upload(blob));
    }
    return out;
  }

  private client(customFetch?: typeof fetch) {
    return createFalClient({
      credentials: this.credentials,
      ...(customFetch && { fetch: customFetch }),
    });
  }

  private async publicKeys(force: boolean): Promise<Jwk[]> {
    const fresh = this.jwks !== null && Date.now() - this.jwks.fetchedAt < JWKS_TTL_MS;
    if (!force && fresh && this.jwks) return this.jwks.keys;
    const response = await fetch(JWKS_URL);
    if (!response.ok) throw new Error(`fal JWKS fetch failed: HTTP ${response.status}`);
    const { keys } = (await response.json()) as { keys: Jwk[] };
    this.jwks = { keys, fetchedAt: Date.now() };
    return keys;
  }
}

/**
 * A 422 with `content_policy_violation` is the model refusing the input —
 * the one failure the user can act on. Any other 4xx is the request itself
 * failing. fal does not bill a request that did not complete.
 *
 * A network error, a 429 or a 5xx says nothing about the render, only that
 * we couldn't read it this time. Those are rethrown, so the caller retries
 * the read instead of failing a render that may have finished and been
 * paid for.
 */
function failureOf(err: unknown): JobStatus {
  if (err instanceof ValidationError) {
    const refused = err.fieldErrors.some((e) => e.type === "content_policy_violation");
    const reason = err.fieldErrors.map((e) => `${e.loc.join(".")}: ${e.msg}`).join("; ");
    return { state: "failed", reason: reason || "Unprocessable request", refused, billable: false };
  }
  if (err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 429) {
    return {
      state: "failed",
      reason: `HTTP ${err.status}: ${JSON.stringify(err.body)}`,
      refused: false,
      billable: false,
    };
  }
  throw err;
}

function mimeOf(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".mp4")) return "video/mp4";
  if (lower.endsWith(".mov")) return "video/quicktime";
  return "image/jpeg";
}
