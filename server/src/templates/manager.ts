import type { Resolution } from "@creator/shared";
import { getStorage } from "../storage/index.js";
import { toIdString } from "../utils/ids.js";
import type { PaginationQuery } from "../utils/validators.js";
import { getProvider } from "../video/index.js";
import { Repo } from "./repo.js";
import type { AuthoredTemplate, TemplateDoc, TemplateResponse } from "./types.js";

/** What one credit sells for, $0.50, in tenths of a cent (decided 2026-11-23). */
const CREDIT_TENTH_CENTS = 500;

/**
 * Price over vendor cost (decided 2026-11-23). Covers the refunds we absorb
 * on `ffmpeg_error` and `collect_failed`, Stripe's fee, and a bad render
 * the user pays to redo.
 */
const MARKUP = 3;

/** Preview, poster and hero URLs: long enough for one visit to the gallery. */
const BROWSER_URL_TTL_SECONDS = 60 * 60;

export class Manager {
  /**
   * The authoring path. The price is fixed here, once, from the vendor's
   * rate, and never recomputed at render time: a job holds what it was
   * charged, and a rate change reprices only templates authored after it.
   * The rate is the installed adapter's, so author with the real vendor:
   * under `VIDEO_PROVIDER=fake` the price is the fake's.
   */
  static async create(authored: AuthoredTemplate): Promise<TemplateDoc> {
    return Repo.create({
      ...authored,
      costCredits: priceCredits(authored.resolution, authored.durationSeconds),
    });
  }

  static async listLive(page: PaginationQuery): Promise<TemplateResponse[]> {
    const templates = await Repo.listLive(page);
    return Promise.all(templates.map(Manager.toResponse));
  }

  static async findFeatured(): Promise<TemplateResponse> {
    return Manager.toResponse(await Repo.findFeatured());
  }

  static async findLiveBySlug(slug: string): Promise<TemplateResponse> {
    return Manager.toResponse(await Repo.findLiveBySlug(slug));
  }

  /**
   * `pipeline` and `sourceVideoKey` never leave the server: the prompts are
   * the product and the footage is the template. Stripped here, not in the
   * router, so every caller gets the same treatment. The other keys go out
   * as signed URLs (see "Public URLs for template images" under Parked in
   * docs/architecture.md).
   */
  static async toResponse(template: TemplateDoc): Promise<TemplateResponse> {
    const storage = getStorage();
    const [previewUrl, posterUrl, heroImageUrl] = await Promise.all([
      storage.signedBrowserUrl(template.previewKey, BROWSER_URL_TTL_SECONDS),
      storage.signedBrowserUrl(template.posterKey, BROWSER_URL_TTL_SECONDS),
      template.heroImageKey
        ? storage.signedBrowserUrl(template.heroImageKey, BROWSER_URL_TTL_SECONDS)
        : null,
    ]);
    return {
      _id: toIdString(template._id),
      slug: template.slug,
      title: template.title,
      version: template.version,
      occasions: [...template.occasions],
      previewUrl,
      posterUrl,
      heroImageUrl,
      status: template.status,
      costCredits: template.costCredits,
      durationSeconds: template.durationSeconds,
      resolution: template.resolution,
      fieldSchema: template.fieldSchema.map((f) => ({
        key: f.key,
        label: f.label,
        kind: f.kind,
        inputType: f.inputType,
        maxLength: f.maxLength,
        required: f.required,
      })),
      createdAt: template.createdAt.toISOString(),
    };
  }
}

/**
 * Vendor cost times markup, rounded up to whole credits. The cost is first
 * rounded to tenths of a cent: `0.14 * 25` is `3.5000000000000004`, and
 * rounding up that float would charge 22 credits for a price that is
 * exactly 21. Whole cents would be too coarse: a rate with a third decimal
 * would lose it and could undercharge.
 */
function priceCredits(resolution: Resolution, durationSeconds: number): number {
  const usdPerSecond = getProvider().editUsdPerSecond(resolution);
  const costTenthCents = Math.round(usdPerSecond * durationSeconds * 1000);
  return Math.ceil((costTenthCents * MARKUP) / CREDIT_TENTH_CENTS);
}
