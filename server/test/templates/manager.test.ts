import {
  aspectRatioSchema,
  occasionSchema,
  resolutionSchema,
  templateStatusSchema,
} from "@creator/shared";
import { Manager } from "../../src/templates/manager.js";
import type { AuthoredTemplate } from "../../src/templates/types.js";
import { FakeProvider } from "../../src/video/fake.js";
import { setProvider } from "../../src/video/index.js";
import { useMongo } from "../setup/mongo.js";

/**
 * The price a template is stored with: vendor rate × 3 ÷ $0.50 a credit,
 * rounded up. Priced at Wan's 720p rate, $0.14/s.
 */
useMongo();

class WanRateProvider extends FakeProvider {
  editUsdPerSecond(): number {
    return 0.14;
  }
}
setProvider(new WanRateProvider());

function authored(slug: string, durationSeconds: number): AuthoredTemplate {
  return {
    slug,
    title: slug,
    version: 1,
    occasions: [occasionSchema.enum.fun],
    sourceVideoKey: `templates/${slug}/source.mp4`,
    previewKey: `templates/${slug}/preview.mp4`,
    posterKey: `templates/${slug}/poster.jpg`,
    status: templateStatusSchema.enum.draft,
    durationSeconds,
    resolution: resolutionSchema.enum["720p"],
    aspectRatio: aspectRatioSchema.enum["9:16"],
    seed: 1,
    audio: true,
    fieldSchema: [],
    pipeline: [],
  };
}

it("prices from the vendor rate, rounding up only a real fraction", async () => {
  /** $2.10 × 3 = $6.30 is 12.6 credits, so 13: the Santa template. */
  expect((await Manager.create(authored("santa", 15))).costCredits).toBe(13);
  /** $3.50 × 3 = $10.50 is exactly 21; the float `0.14 * 25` would round up to 22. */
  expect((await Manager.create(authored("exact", 25))).costCredits).toBe(21);
});
