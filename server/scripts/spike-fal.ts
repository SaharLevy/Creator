/**
 * Throwaway P1 test harness. Answers the questions in CLAUDE.md's "Current
 * state" and nothing else:
 *
 *   1. Does the image model accept a real photo and return a usable sheet?
 *   2. Does that sheet clear Seedance's face filter?
 *   3. Does a RAW photo actually get refused? Nothing has ever verified the
 *      premise the whole architecture rests on.
 *   4. In a two-person clip, can the prompt say WHICH person gets which face?
 *      That answer decides whether MVP has multi-character templates at all.
 *
 * Run them in that order and stop at the first one that fails — each answer
 * can make the ones after it moot.
 *
 * Deliberately NOT wired into server/src/video/. The VideoProvider adapter is
 * written after these answers, not before. Delete this file once they're known.
 *
 * Run from the repo ROOT — that is where the workspace is defined.
 *
 *   npm run spike:fal -w server                  prints the options
 *   npm run spike:fal -w server -- sheet
 *   npm run spike:fal -w server -- sheet,video
 *   npm run spike:fal -w server -- pair,swap
 */

import { execFileSync } from "node:child_process";
import { openAsBlob } from "node:fs";
import { access, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { ApiError, ValidationError, fal } from "@fal-ai/client";

// ===========================================================================
// CONFIG — everything you'd want to change between runs lives here
// ===========================================================================

/**
 * Sheets you already generated, relative to fixtures/. Reusing them skips the
 * image call entirely.
 *
 *   const SHEET_PATHS = ["out/20260905-101500-sheet.png"];
 *
 * `video` and `raw` take one reference. `pair` and `swap` take two or more and
 * have no fallback: the `sheet` test produces exactly one sheet per invocation,
 * so a second one cannot appear mid-run without a paid call nobody asked for.
 *
 * Order is the experiment. `pair` sends these as written, `swap` sends them
 * reversed, and nothing else differs between those two calls.
 */
const SHEET_PATHS: readonly string[] = [];

/**
 * Widened on purpose — with `as const` the compiler pins `photos` to a
 * one-element tuple and the length checks below become "impossible" errors the
 * moment you add or remove a filename.
 */
type SpikeConfig = {
  photos: readonly string[];
  source: string;
  sheetPromptFile: string;
  editPromptFile: string;
  image: {
    quality: string;
    outputFormat: string;
    numImages: number;
    imageSize: string | { width: number; height: number };
    background: string;
  };
  video: {
    resolution: string;
    duration: string;
    generateAudio: boolean;
    aspectRatio: string;
    seed: number | null;
  };
  kling: {
    source: string;
    keepAudio: boolean;
    tier: "standard" | "pro";
    elementFrontal: string | null;
    elementReferences: readonly string[];
  };
  location: {
    promptFile: string;
    imageSize: { width: number; height: number };
    quality: string;
  };
  wan: {
    source: string;
    references: readonly string[];
    referenceOnlyImages: readonly string[];
    tier: "standard" | "prime";
    resolution: "480p" | "720p" | "1080p";
    duration: "match-source" | number | null;
    referenceOnlyDuration: number | null;
    aspectRatio: "adaptive" | "16:9" | "4:3" | "1:1" | "3:4" | "9:16";
    audio: boolean;
    promptExpansion: boolean;
    thinking: boolean;
    seed: number | null;
    editPromptFile: string;
    referencePromptFile: string;
  };
};

const CONFIG: SpikeConfig = {
  /** Fixture filenames, relative to fixtures/. gpt-image-2.5 accepts up to 16. */
  photos: ["chatGPT-Noam1.png", "chatGPT-Noam2.jpeg", "chatGPT-Noam3.jpeg"],

  /**
   * 1.8-30.2s, MP4 or MOV, <=200 MB. Used by the video and raw tests.
   *
   * nohuman.mp4 while the sheet is on trial: it is the top 200px of
   * source.mp4 scaled up, so same footage and same encoder with both people
   * cropped out — and it is the ONE video proven to pass moderation. That
   * makes it a clean carrier: any refusal is unambiguously the sheet.
   * Switch back to source.mp4 once the reference question is settled.
   */
  source: "nohuman.mp4",

  /**
   * Prompt files live in scripts/prompts/ and are plain text — no quoting, no
   * escaping, newlines wherever you want them. One file per variant: copy
   * sheet.txt to sheet-grid.txt, edit it, and point this at the new name.
   * The sidecar records both the filename and the exact text that was sent.
   *
   * A name containing `/` is resolved from the repo ROOT instead, so a prompt
   * can live beside the idea that produced it: "studio/ideas/x/edit.txt".
   *
   * sheet-wan.txt is the Wan layout — four panels in a row (face, front, left
   * side, back), no labels, no expression row — made to be cut apart by
   * `sheet-split` and sent as Image 1..4. sheetV2.txt is the Seedance-era
   * sheet, kept for comparison.
   */
  sheetPromptFile: "sheet-wan.txt",

  /**
   * Must stay phrased as an EDIT of @Video1. Worded as a generation the same
   * endpoint silently builds a new clip around the references instead of
   * editing the footage — same 200, wrong output.
   *
   * @Image and @Video are numbered per array, so @Video1 is video_urls[0] no
   * matter how many images are attached.
   */
  editPromptFile: "edit-cockpit-element.txt",

  image: {
    /**
     * auto | low | medium | high | xhigh | max. The last two are new in
     * gpt-image-2.5. At 3840x2160: high $0.10, xhigh $0.18, max $0.40 —
     * 2.5 `max` costs less than gpt-image-2 `high` did.
     */
    quality: "high",
    /** jpeg | png | webp */
    outputFormat: "png",
    /** 1-4 */
    numImages: 1,
    /**
     * Explicit pixels, not a preset. The named presets (`auto`, `square_hd`,
     * `landscape_16_9`, …) are still accepted, but what they map to is
     * undocumented and wrong where it IS documented: fal's own page says
     * `landscape_16_9` is 1024x576, and a real call returned 1088x608 — a
     * different aspect ratio AND only 0.66 MP. A composite sheet starved of
     * pixels is the single biggest thing that makes it look bad.
     *
     * 3840x2160 for the Wan sheet: four panels in a row means each panel is
     * 960x2160, and the face panel is the only full-resolution face the video
     * model will ever see. It is the largest size gpt-image-2.5 sells, and it
     * is 8.29 MP — too big for Seedream, so `sheet-seedream` needs it
     * lowered (2048x1152 fits both the 4:1 row and Seedream's cap).
     *
     * Constraints, checked in preflight before any paid call:
     *   both edges a multiple of 16
     *   longest edge at most 3840
     *   aspect ratio at most 3:1
     *   total pixels between 655,360 and 8,294,400
     *
     * Cost scales with resolution AND quality — this is not free to raise.
     */
    imageSize: { width: 3840, height: 2160 },
    /** auto | transparent | opaque */
    background: "auto",
  },

  video: {
    /** 480p | 720p | 1080p — cost scales with pixels */
    resolution: "480p",
    /**
     * "match-source" is OUR word, not the vendor's: probe the source clip and
     * send its length rounded to a whole second. Anything else is passed
     * straight through and must be a STRING in "4".."30" — a number is a 422.
     *
     * Deliberately never sends the vendor's own "auto". Verified against fal's
     * schema on 2026-09-10, `auto` means "let the model decide based on the
     * prompt" — NOT "match the reference video". Nothing in the schema ties
     * duration to video_urls at all. So on a 6.05s source `auto` can return 4s
     * or 10s depending on how the prompt reads, and every FFmpeg overlay
     * timing downstream is then wrong in a way that looks like an FFmpeg bug.
     *
     * The enum is whole seconds only, so a 6.05s source can only ask for "6".
     * That 0.05s is why a real template gets trimmed to a whole second before
     * it becomes a template.
     */
    duration: "match-source",
    /** Defaults to true at the vendor. FFmpeg lays licensed audio later. */
    generateAudio: false,
    /** auto | 21:9 | 16:9 | 4:3 | 1:1 | 3:4 | 9:16 */
    aspectRatio: "auto",

    /**
     * Pin this and `pair` vs `swap` differ in reference ORDER and nothing else,
     * which is the only way that comparison proves anything. Left null and each
     * condition is one sample from a stochastic model — run each twice instead.
     *
     * Confirmed against fal's schema on 2026-09-10: the endpoint accepts an
     * integer seed. Its own warning is worth keeping in mind — "results may
     * still vary slightly even with the same seed" — so a pinned seed narrows
     * the variance, it does not remove it.
     *
     * Also useful outside pair/swap: keep the seed fixed, change one line of
     * the prompt, and the difference in the output is attributable to the
     * prompt rather than to the roll of the dice.
     */
    seed: 20260910,
  },

  kling: {
    /**
     * Its own source file, because Kling's limits differ from Seedance's:
     * 3-15s, and every edge between 720 and 3840px. source.mp4 is 480x854 and
     * fails the minimum, so source720.mp4 is it upscaled with lanczos:
     *
     *   ffmpeg -i source.mp4 -vf "scale=720:1280:flags=lanczos" \
     *          -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p \
     *          -c:a copy source720.mp4
     *
     * Same footage, same framing, same 6.05s — only the pixel count differs,
     * so a result here is still comparable with the Seedance runs.
     */
    source: "source720.mp4",

    /** The source has an AAC track. FFmpeg lays licensed audio later anyway. */
    keepAudio: false,

    /** standard $0.126/s · pro $0.168/s. Quality, not policy — both moderate alike. */
    tier: "pro",

    /**
     * Kling's `elements` field, and the reason this test exists in its second
     * form. The first run passed the sheet in `image_urls`, which the schema
     * calls "reference images for style/appearance" — a weak hint. The result
     * was recognisable but flat: neutral expression, soft skin, and it kept
     * the original man's slim build despite the prompt asking for Sahar's.
     *
     * `elements` is the character mechanism instead — "elements
     * (characters/objects) to include", a frontal view plus 1-3 further
     * angles, cited in the prompt as @Element1. It is the API's own version of
     * a character sheet.
     *
     * Real photos rather than a generated sheet, on purpose. The sheet only
     * ever existed because Seedance refused raw photos; Kling has no such
     * rule, and a real photograph carries detail no generated sheet does.
     * If this works, the whole sheet step can go.
     *
     * Set elementFrontal to null to fall back to the old image_urls path.
     */
    elementFrontal: "sahar1.JPG",
    elementReferences: ["sahar2.JPG", "sahar3.JPG"],
  },

  location: {
    /**
     * A text-to-image prompt for the place a source clip is filmed in: the
     * Christmas house, the honey-floored room. The studio pipeline writes
     * one as studio/ideas/<slug>/location.txt when the story needs a
     * specific place; a `/` in the name resolves from the repo root.
     */
    promptFile: "studio/ideas/santa-fireplace-oops/location.txt",

    /**
     * Portrait, because the clip is 9:16. 1024x1536 is the closest size
     * gpt-image-2.5 sells (2:3) and costs $0.04 at high. This is a scene
     * plate, not a face — it does not need the sheet's pixels.
     */
    imageSize: { width: 1024, height: 1536 },

    /** low | medium | high | xhigh | max */
    quality: "high",
  },

  wan: {
    /**
     * Only the `wan` test sends a source. Wan's limits on it are loose: up to
     * 5 clips totalling 15s, each at 16fps or better, and no documented pixel
     * bound.
     *
     * santa-source.mp4 is the `wan-ref` output 20260913-041915 (Sahar as
     * Santa) trimmed to exactly 15.00s — the vendor returned 15.02s, which
     * fails the 15s cap by a rounding error:
     *
     *   ffmpeg -i out/20260913-041915-wan-ref.mp4 -t 15 \
     *          -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p \
     *          -c:a aac -b:a 192k santa-source.mp4
     *
     * This is the full loop: an authored clip becomes the template, and a
     * second person's sheet edits it.
     */
    source: "santa-source.mp4",

    /**
     * Sent as `reference_image_urls`, cited in the prompt as Image 1..N in
     * THIS order. Up to 10.
     *
     * Two conditions, run separately and compared:
     *
     *   raw photos      the moderation answer — does Wan refuse a real face?
     *   split panels    the consistency answer — the four crops `sheet-split`
     *                   writes to out/, in the order the preamble expects:
     *                   face, front, side, back.
     *
     *   references: [
     *     "out/20260913-120000-sheet-face.png",
     *     "out/20260913-120000-sheet-front.png",
     *     "out/20260913-120000-sheet-side.png",
     *     "out/20260913-120000-sheet-back.png",
     *   ],
     *
     * Wan's guides agree on what a reference should be: a plain background, a
     * clean silhouette, and 3-5 views for a character that turns. Whichever
     * set works, keep the exact same files for every later call — swapping in
     * a "same but slightly different" reference shifts the identity.
     */
    references: [
      "out/20260913-204118-sheet-face.png",
      "out/20260913-204118-sheet-front.png",
      "out/20260913-204118-sheet-side.png",
      "out/20260913-204118-sheet-back.png",
    ],

    /**
     * References for `wan-ref` only — the AUTHORING call, where there is no
     * Video 1 and the prompt describes the scene. What goes here is a
     * location plate from the `location` test, so the clip is built around
     * a place you chose rather than one the model imagined:
     *
     *   referenceOnlyImages: ["out/20260913-140000-location.png"],
     *
     * generate.txt then cites it as Image 1. Empty means a text-only
     * generation, which is also fine. Nobody's face belongs here: the
     * source clip has a placeholder person in it on purpose.
     */
    referenceOnlyImages: [
      "out/20260913-041710-location.png",
      "out/20260913-034356-sheet-face.png",
      "out/20260913-034356-sheet-front.png",
      "out/20260913-034356-sheet-side.png",
      "out/20260913-034356-sheet-back.png",
    ],

    /**
     * Same schema at two prices. Standard $0.05 / $0.10 / $0.20 per second
     * at 480p / 720p / 1080p; Prime $0.068 / $0.14 / $0.28. Quality, not
     * policy — nothing suggests they moderate differently.
     */
    tier: "prime",

    /** 480p | 720p | 1080p. The vendor default is 1080p; that is $0.28/s. */
    resolution: "720p",

    /**
     * For the `wan` test. "match-source" is OUR word again: the probed length
     * of CONFIG.wan.source, rounded to a whole second. An integer 2-30 is
     * passed through. `null` is the vendor's "smart duration" — the model
     * picks a length from the prompt and references, which is precisely the
     * thing that makes every overlay timing downstream wrong, so it is here
     * for experiments only.
     */
    duration: 15,

    /**
     * For the `wan-ref` test, which has no source to match. Integer 2-30, or
     * null for smart duration. Same integer as `duration` so the authored
     * clip and its edit are the length the story was timed to.
     */
    referenceOnlyDuration: 15,

    /**
     * `adaptive` lets the model pick. With a reference video that follows the
     * clip; with images only it is a guess, so set 9:16 explicitly if the
     * `wan-ref` output comes back landscape.
     */
    aspectRatio: "9:16",

    /**
     * On since 2026-09-13: FILMCRAFT now allows two short spoken lines and
     * the model's own ambient and effects. FFmpeg still lays licensed music
     * later; how the two tracks mix is undecided.
     */
    audio: true,

    /**
     * The vendor rewrites the prompt before generation and says turning that
     * off "is likely to degrade generation quality". The risk is the opposite
     * of Seedance's: a rewrite could drop the "Edit Video 1" phrasing that
     * puts the model in editing mode. The response carries `actual_prompt`,
     * the rewritten text, and the sidecar records it — read that before
     * blaming the model. Flip to false for the control run.
     */
    promptExpansion: true,

    /** "Enhanced reasoning before generation." Off — slower, and one more variable. */
    thinking: false,

    /** Same seed as the Seedance and Kling runs. 0..2147483647 or null. */
    seed: 20260910,

    /**
     * Wan cites references positionally as "Image 1" and "Video 1" — no `@`.
     * The Seedance and Kling prompts do not port unchanged, so Wan gets its
     * own files.
     */
    editPromptFile: "studio/ideas/santa-fireplace-oops/edit.txt",

    /** The images-only variant. No Video 1 exists, so it describes the scene. */
    referencePromptFile: "studio/ideas/santa-fireplace-oops/generate.txt",
  },
};

// ===========================================================================

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "..", "..");
const FIXTURES = resolve(HERE, "fixtures");
const OUT = resolve(FIXTURES, "out");
const PROMPTS = resolve(HERE, "prompts");

/**
 * gpt-image-2.5 replaced gpt-image-2 on 2026-09-13: same edit endpoint shape,
 * same 16-image input cap, half the latency, two extra quality tiers, and
 * cheaper at every size — `high` at 3840x2160 is $0.10 against $0.41. Flare
 * and Sunburst cost the same; Flare is the fast default, Sunburst trades time
 * for detail. The gpt-image-2 route stays here so an old sidecar's endpoint
 * still means something.
 *
 * Neither carries a `fal-ai/` prefix — `fal-ai/gpt-image-2/edit-image` and
 * `fal-ai/bytedance/seedance-2.5/reference-to-video` both 404 (2026-09-04).
 */
const IMAGE_ENDPOINT = "openai/gpt-image-2.5/flare/edit";
const IMAGE_ENDPOINT_GPT_IMAGE_2 = "openai/gpt-image-2/edit";

/** Same model, no input images — location plates start from text alone. */
const IMAGE_ENDPOINT_TEXT_TO_IMAGE = "openai/gpt-image-2.5/flare/text-to-image";
const VIDEO_ENDPOINT = "bytedance/seedance-2.5/reference-to-video";

/**
 * ByteDance's own image model, kept ALONGSIDE gpt-image-2 rather than
 * replacing it, so the two sheets can be compared.
 *
 * On 2026-09-10 Seedance refused the gpt-image-2 sheet with
 * `partner_validation_failed`. ByteDance documents an allowlist of references
 * it accepts — faces from Seedance itself, tail-frames of Seedance videos, and
 * faces from Seedream — which suggests the refusal turns on PROVENANCE and not
 * only on photorealism. An OpenAI model's output is not on that list.
 *
 * So: same photos, same prompt, same output size, ByteDance's model. Then ask
 * Seedance whether it accepts its own family's work.
 */
const IMAGE_ENDPOINT_SEEDREAM = "bytedance/seedream/v5/pro/edit";

/**
 * A different model family entirely, and the reason it is here: Seedance
 * refused a photoreal likeness from THREE different sources — gpt-image-2, a
 * plain portrait crop, and ByteDance's own Seedream. The remaining question is
 * whether that is ByteDance policy or an industry-wide one, and the only way
 * to answer it is to send the same reference somewhere else.
 *
 * Conveniently Kling cites references the same way — `@Video1`, `@Image1` — so
 * the prompts port across almost unchanged and the comparison stays honest.
 *
 * `standard` rather than `pro` or `4k`: this is a moderation question, and the
 * tiers differ in output quality, not in policy. $0.126/s against $0.168 and
 * $0.42.
 */
const KLING_ENDPOINTS = {
  standard: "fal-ai/kling-video/o3/standard/video-to-video/edit",
  pro: "fal-ai/kling-video/o3/pro/video-to-video/edit",
} as const;

/**
 * $/second, from fal's pricing page on 2026-09-10. Used only to print what a
 * run will cost before it runs — there is no 4k entry because 4k ($0.42/s) is
 * not worth paying while the source is an upscaled 480p clip.
 */
const KLING_PRICE_PER_SECOND = { standard: 0.126, pro: 0.168 } as const;

/** Kling's own limits on the source clip. Narrower than Seedance's. */
const KLING_SOURCE_MIN_SECONDS = 3;
const KLING_SOURCE_MAX_SECONDS = 15;
const KLING_EDGE_MIN = 720;
const KLING_EDGE_MAX = 3840;

/**
 * Alibaba's model, the third family in the bake-off. Kling accepted the
 * likeness Seedance refused; this asks whether a newer model does the same
 * and does it better.
 *
 * There is NO Wan 3 edit endpoint — `alibaba/wan-3.0/edit-video` and
 * `/video-to-video` both 404 (checked 2026-09-11). The only Wan 3 route that
 * takes a video is `reference-to-video`, which conditions a generation on
 * references: the same situation as Seedance, where "edit" is something the
 * prompt says rather than something the endpoint does. So both Wan tests hit
 * this one endpoint, and the only difference between them is whether a
 * reference video is attached.
 *
 * The `prime` tier has an identical schema at 1.4x the price.
 */
const WAN_ENDPOINTS = {
  standard: "alibaba/wan-3.0/reference-to-video",
  prime: "alibaba/wan-3.0-prime/reference-to-video",
} as const;

/** $/second by tier and resolution, from fal's Wan 3 page on 2026-09-11. */
const WAN_PRICE_PER_SECOND = {
  standard: { "480p": 0.05, "720p": 0.1, "1080p": 0.2 },
  prime: { "480p": 0.068, "720p": 0.14, "1080p": 0.28 },
} as const;

/** From the endpoint's OpenAPI schema. No pixel bound is documented. */
const WAN_REF_IMAGES_MAX = 10;
const WAN_REF_VIDEO_SECONDS_MAX = 15;
const WAN_REF_VIDEO_FPS_MIN = 16;

/** `duration` is an integer here, not Seedance's string enum. */
const WAN_DURATION_MIN = 2;
const WAN_DURATION_MAX = 30;

/** Seedance rejects reference videos outside this window with a 422. */
const SOURCE_MIN_SECONDS = 1.8;
const SOURCE_MAX_SECONDS = 30.2;

/** `duration` is a string enum, "4".."30". */
const DURATION_MIN = 4;
const DURATION_MAX = 30;

/** Seedance takes up to 30 reference images, 30 MB each. */
const IMAGE_COUNT_MAX = 30;

/**
 * gpt-image-2.5's real size limits. Not in fal's JSON schema — that only
 * carries a generic 1..14142 bound per side, which the model itself does not
 * honour. Checked locally so a bad size fails for free instead of as a paid
 * 422. 3840 is inclusive: it is the size fal's own price table lists.
 */
const IMAGE_EDGE_MULTIPLE = 16;
const IMAGE_EDGE_MAX = 3840;
const IMAGE_ASPECT_MAX = 3;
const IMAGE_PIXELS_MIN = 655_360;
const IMAGE_PIXELS_MAX = 8_294_400;

/** Above this the vendor calls the size experimental, not invalid. */
const IMAGE_PIXELS_EXPERIMENTAL = 2560 * 1440;

/**
 * Seedream's limits are its own and NARROWER at the top than gpt-image-2's:
 * total pixels between 1024x1024 and 2048x2048, aspect between 1/16 and 16.
 * No multiple-of-16 rule and no quality/background parameters.
 *
 * 1808x2256 (4.07 MP) satisfies both models, which is why the sheet keeps that
 * size — a sheet generated at a different resolution would not be a fair
 * comparison against the gpt-image-2 one.
 */
const SEEDREAM_PIXELS_MIN = 1024 * 1024;
const SEEDREAM_PIXELS_MAX = 2048 * 2048;
const SEEDREAM_ASPECT_MAX = 16;

const TESTS = [
  "sheet",
  "sheet-seedream",
  "sheet-split",
  "location",
  "video",
  "raw",
  "pair",
  "swap",
  "kling",
  "wan",
  "wan-ref",
] as const;
type Test = (typeof TESTS)[number];

/** The tests that call an image model rather than the video endpoint. */
const SHEET_TESTS = ["sheet", "sheet-seedream"] as const;
type SheetTest = (typeof SHEET_TESTS)[number];

/**
 * `sheet-split` is local and free: ffmpeg cuts a sheet-wan.txt sheet into its
 * four panels. Wan reads separate images better than one grid — a face that
 * is an eighth of a composite is a face the model downsamples to nothing —
 * and one image call keeps the identity consistent across the views in a way
 * four separate calls would not.
 *
 * The panel order is the citation order the Wan preamble relies on.
 */
const SHEET_PANELS = ["face", "front", "side", "back"] as const;

/**
 * Fraction of a panel trimmed from every edge so the black border lines
 * (and any sliver of the neighbouring panel) stay out of the reference.
 */
const SHEET_SPLIT_INSET = 0.02;

const VIDEO_TESTS = ["video", "raw", "pair", "swap"] as const;
type VideoTest = (typeof VIDEO_TESTS)[number];

/**
 * Kling stands apart from VIDEO_TESTS: different vendor, different input
 * shape (`video_url` singular, no duration on the edit endpoint), different
 * source limits. Sharing runVideoCall with it would mean branching inside the
 * one function whose whole job is to keep the Seedance calls identical.
 */
function isKlingTest(test: Test): test is "kling" {
  return test === "kling";
}

/**
 * Two tests, one endpoint, one variable: `wan` attaches the source clip as
 * Video 1, `wan-ref` sends the same references with no clip at all. Kept
 * apart from the Seedance and Kling calls for the same reason those are kept
 * apart from each other.
 */
const WAN_TESTS = ["wan", "wan-ref"] as const;
type WanTest = (typeof WAN_TESTS)[number];

function isWanTest(test: Test): test is WanTest {
  return (WAN_TESTS as readonly string[]).includes(test);
}

function isSheetTest(test: Test): test is SheetTest {
  return (SHEET_TESTS as readonly string[]).includes(test);
}

function isVideoTest(test: Test): test is VideoTest {
  return (VIDEO_TESTS as readonly string[]).includes(test);
}

/**
 * The raw test's outcome. A refusal only counts as confirmation if we can name
 * the reason — "any non-200" is not proof.
 */
type RawVerdict = "FILTER_CONFIRMED" | "RAW_PHOTO_ACCEPTED" | "INCONCLUSIVE";

// ---------------------------------------------------------------------------
// Cost
// ---------------------------------------------------------------------------

/**
 * The client's `Result<T>` is `{ data, requestId }` — it exposes no cost at
 * all, and drops response headers on the floor. The billed amount does come
 * back, as an `x-fal-billable-units` header, so the only way to see it is to
 * hand fal our own fetch and read the header on the way past.
 *
 * Units, not dollars: the dollar figure needs the endpoint's unit price, which
 * the API does not return. Multiply by the price on the model's fal.ai page.
 */
let billableUnits: string[] = [];

const capturingFetch: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  const units = response.headers.get("x-fal-billable-units");
  if (units !== null) billableUnits.push(units);
  return response;
};

function resetCost(): void {
  billableUnits = [];
}

function reportedCost(): string {
  if (billableUnits.length === 0) {
    return "not reported by the API (no x-fal-billable-units header seen)";
  }
  return `${billableUnits.join(" + ")} billable unit(s) — multiply by the unit price on the model's fal.ai page for dollars`;
}

// ---------------------------------------------------------------------------
// Failure reporting
// ---------------------------------------------------------------------------

/**
 * `err.message` on a 422 is the literal string "Unprocessable Entity" — the
 * client builds it from `body.message`, which a 422 body does not have. The
 * vendor's actual words live in `body.detail[].msg`, normalised by the
 * `fieldErrors` getter. Printing `err.message` here would throw away the exact
 * refusal text, which is the one thing this harness exists to capture.
 */
function describeFalError(err: unknown): string {
  if (err instanceof ValidationError) {
    const lines = err.fieldErrors.map(
      (e) => `    [${e.type}] ${e.loc.join(".")}: ${e.msg}`,
    );
    return [
      `  HTTP ${err.status}   requestId: ${err.requestId}`,
      "  vendor said, verbatim:",
      ...lines,
    ].join("\n");
  }
  if (err instanceof ApiError) {
    return [
      `  HTTP ${err.status}   requestId: ${err.requestId}`,
      `  body: ${JSON.stringify(err.body)}`,
    ].join("\n");
  }
  return `  ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`;
}

function isRefusal(err: unknown): boolean {
  return (
    err instanceof ValidationError &&
    err.fieldErrors.some((e) => e.type === "content_policy_violation")
  );
}

function statusOf(err: unknown): number | null {
  return err instanceof ApiError ? err.status : null;
}

function requestIdOf(err: unknown): string | null {
  return err instanceof ApiError ? err.requestId : null;
}

function bodyOf(err: unknown): unknown {
  if (err instanceof ApiError) return err.body;
  return { message: err instanceof Error ? err.message : String(err) };
}

/**
 * Classifies the raw-photo test. Only a named face or content-policy reason
 * counts as confirmation.
 *
 * `face_detection_error` is deliberately INCONCLUSIVE: "could not detect a
 * face in the image" is a detection failure, not a policy rejection. A photo
 * it could not find a face in tells us nothing about whether it rejects faces
 * it does find.
 */
function classifyRaw(err: unknown): { verdict: RawVerdict; reason: string } {
  if (err instanceof ValidationError) {
    const policy = err.fieldErrors.find(
      (e) => e.type === "content_policy_violation",
    );
    if (policy !== undefined) {
      return {
        verdict: "FILTER_CONFIRMED",
        reason: `error type content_policy_violation — "${policy.msg}"`,
      };
    }

    const faceDetect = err.fieldErrors.find(
      (e) => e.type === "face_detection_error",
    );
    if (faceDetect !== undefined) {
      return {
        verdict: "INCONCLUSIVE",
        reason: `face_detection_error — "${faceDetect.msg}". This is the model failing to FIND a face, not refusing one it found. Try a photo with a larger, clearer, front-on face.`,
      };
    }

    const worded = err.fieldErrors.find((e) =>
      /real person|content polic|moderation|nsfw|safety|not allowed|prohibited/i.test(
        e.msg,
      ),
    );
    if (worded !== undefined) {
      return {
        verdict: "FILTER_CONFIRMED",
        reason: `error type ${worded.type}, but the message names a policy reason — "${worded.msg}" (matched on wording, not on error type — read the sidecar before trusting it)`,
      };
    }

    return {
      verdict: "INCONCLUSIVE",
      reason: `HTTP 422, but no field error names a face or content-policy reason. Types seen: ${err.fieldErrors.map((e) => e.type).join(", ") || "(none)"}. This looks like a malformed request, not a refusal.`,
    };
  }

  if (err instanceof ApiError) {
    if (err.status === 401 || err.status === 403) {
      return {
        verdict: "INCONCLUSIVE",
        reason: `HTTP ${err.status} — authentication, not moderation. Check VENDOR_API_KEY.`,
      };
    }
    return {
      verdict: "INCONCLUSIVE",
      reason: `HTTP ${err.status} — a transport or service failure, not a moderation decision.`,
    };
  }

  return {
    verdict: "INCONCLUSIVE",
    reason: `The call did not reach a verdict: ${err instanceof Error ? err.message : String(err)}`,
  };
}

function die(message: string): never {
  console.error(`\n${message}\n`);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Local helpers
// ---------------------------------------------------------------------------

/**
 * Seedance's response carries `file_size` but no duration, so the
 * duration_mismatch question can only be answered by probing the file we
 * downloaded. ffmpeg is already a hard dependency of the finalize step.
 */
function probeDuration(path: string): number {
  const out = execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      path,
    ],
    { encoding: "utf8" },
  );
  const seconds = Number.parseFloat(out.trim());
  if (!Number.isFinite(seconds)) {
    die(`ffprobe could not read a duration from ${path}. Is it a valid video?`);
  }
  return seconds;
}

/** Kling bounds the pixel dimensions, so preflight has to know them. */
function probeDimensions(path: string): { width: number; height: number } {
  const out = execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=width,height",
      "-of",
      "csv=p=0",
      path,
    ],
    { encoding: "utf8" },
  );
  const [width, height] = out.trim().split(",").map(Number);
  if (
    width === undefined ||
    height === undefined ||
    !Number.isFinite(width) ||
    !Number.isFinite(height)
  ) {
    die(`ffprobe could not read dimensions from ${path}.`);
  }
  return { width, height };
}

/**
 * Wan requires each reference clip to be 16fps or better. ffprobe reports the
 * rate as a fraction ("30000/1001"), so it is divided out here.
 */
function probeFps(path: string): number {
  const out = execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=r_frame_rate",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      path,
    ],
    { encoding: "utf8" },
  );
  const [num, den] = out.trim().split("/").map(Number);
  if (
    num === undefined ||
    !Number.isFinite(num) ||
    (den !== undefined && (!Number.isFinite(den) || den === 0))
  ) {
    die(`ffprobe could not read a frame rate from ${path}.`);
  }
  return den === undefined ? num : num / den;
}

/**
 * A bare filename lives in scripts/prompts/. A name with a `/` in it is a
 * path from the repo root — that is how the studio pipeline's prompts
 * (studio/ideas/<slug>/edit.txt) get sent without being copied here first.
 */
function promptPath(filename: string): string {
  return filename.includes("/")
    ? resolve(REPO_ROOT, filename)
    : resolve(PROMPTS, filename);
}

/** How a prompt file is named in console output. */
function promptLabel(filename: string): string {
  return filename.includes("/") ? filename : `prompts/${filename}`;
}

/**
 * Reads a prompt file. Plain text so prompts can be edited without fighting
 * quoting or JSON escaping.
 *
 * Trailing whitespace is trimmed; everything else, including internal blank
 * lines, is sent exactly as written. There is no comment syntax — every line
 * in the file goes to the model.
 */
async function loadPrompt(filename: string, forTest: string): Promise<string> {
  const path = promptPath(filename);
  if (!(await exists(path))) {
    let available: string[] = [];
    try {
      available = (await readdir(PROMPTS)).filter((f) => f.endsWith(".txt"));
    } catch {
      available = [];
    }

    die(
      [
        `Prompt file not found: ${filename}`,
        "",
        `Looked for: ${path}`,
        "",
        available.length > 0
          ? `Prompts in scripts/prompts/: ${available.join(", ")}`
          : "scripts/prompts/ has no .txt files in it.",
        "",
        `The ${forTest} test reads its prompt from there. Either create the`,
        "file, or point CONFIG at one that exists. A name containing `/` is",
        "resolved from the repo root instead.",
      ].join("\n"),
    );
  }

  const text = (await readFile(path, "utf8")).trim();
  if (text === "") {
    die(`Prompt file ${filename} is empty. Nothing to send.`);
  }
  return text;
}

/**
 * Validates an explicit {width, height} against gpt-image-2's real limits.
 *
 * Worth doing locally: fal's schema accepts anything up to 14142 per side, so
 * an out-of-range size is not caught until the vendor rejects it — and the
 * docs do not say whether it is rejected or silently snapped to something
 * else. Either way you learn it after paying.
 *
 * A string preset is passed through unchecked; only the vendor knows what
 * those mean, and what it says they mean has already proved wrong.
 */
function checkImageSize(size: SpikeConfig["image"]["imageSize"]): string {
  if (typeof size === "string") {
    return `"${size}" (preset — actual pixels undocumented and unreliable)`;
  }

  const { width, height } = size;
  const pixels = width * height;
  const aspect = Math.max(width / height, height / width);
  const problems: string[] = [];

  if (width % IMAGE_EDGE_MULTIPLE !== 0 || height % IMAGE_EDGE_MULTIPLE !== 0) {
    problems.push(
      `both edges must be multiples of ${IMAGE_EDGE_MULTIPLE} — ${width}x${height} is not`,
    );
  }
  if (width > IMAGE_EDGE_MAX || height > IMAGE_EDGE_MAX) {
    problems.push(`the longest edge must be at most ${IMAGE_EDGE_MAX}px`);
  }
  if (aspect > IMAGE_ASPECT_MAX) {
    problems.push(
      `aspect ratio ${aspect.toFixed(2)}:1 exceeds the ${IMAGE_ASPECT_MAX}:1 limit`,
    );
  }
  if (pixels < IMAGE_PIXELS_MIN) {
    problems.push(
      `${pixels.toLocaleString()} total pixels is below the ${IMAGE_PIXELS_MIN.toLocaleString()} minimum`,
    );
  }
  if (pixels > IMAGE_PIXELS_MAX) {
    problems.push(
      `${pixels.toLocaleString()} total pixels is above the ${IMAGE_PIXELS_MAX.toLocaleString()} maximum`,
    );
  }

  if (problems.length > 0) {
    die(
      [
        `CONFIG.image.imageSize is ${width}x${height}, which gpt-image-2.5 will reject:`,
        "",
        ...problems.map((p) => `    ${p}`),
        "",
        "Failing here rather than paying for the 422.",
      ].join("\n"),
    );
  }

  const mp = (pixels / 1_000_000).toFixed(2);
  return pixels > IMAGE_PIXELS_EXPERIMENTAL
    ? `${width}x${height} (${mp} MP — above ${IMAGE_PIXELS_EXPERIMENTAL.toLocaleString()}px the vendor calls this experimental)`
    : `${width}x${height} (${mp} MP)`;
}

/** The same idea as checkImageSize, against Seedream's narrower bounds. */
function checkSeedreamImageSize(
  size: SpikeConfig["image"]["imageSize"],
): string {
  if (typeof size === "string") {
    return `"${size}" (preset — Seedream's own, e.g. auto_2K)`;
  }

  const { width, height } = size;
  const pixels = width * height;
  const aspect = Math.max(width / height, height / width);
  const problems: string[] = [];

  if (pixels < SEEDREAM_PIXELS_MIN) {
    problems.push(
      `${pixels.toLocaleString()} total pixels is below Seedream's ${SEEDREAM_PIXELS_MIN.toLocaleString()} minimum`,
    );
  }
  if (pixels > SEEDREAM_PIXELS_MAX) {
    problems.push(
      `${pixels.toLocaleString()} total pixels is above Seedream's ${SEEDREAM_PIXELS_MAX.toLocaleString()} maximum`,
    );
  }
  if (aspect > SEEDREAM_ASPECT_MAX) {
    problems.push(
      `aspect ratio ${aspect.toFixed(2)}:1 exceeds the ${SEEDREAM_ASPECT_MAX}:1 limit`,
    );
  }

  if (problems.length > 0) {
    die(
      [
        `CONFIG.image.imageSize is ${width}x${height}, which Seedream will reject:`,
        "",
        ...problems.map((p) => `    ${p}`),
        "",
        "Failing here rather than paying for the 422.",
      ].join("\n"),
    );
  }

  return `${width}x${height} (${(pixels / 1_000_000).toFixed(2)} MP)`;
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Vendor output URLs expire. Pull the bytes down before anything else touches
 * them — the same rule the real finalize step follows.
 */
async function download(url: string, to: string): Promise<void> {
  const response = await fetch(url);
  if (!response.ok) {
    die(`Downloading ${url} failed with HTTP ${response.status}.`);
  }
  await writeFile(to, Buffer.from(await response.arrayBuffer()));
}

function stamp(): string {
  const d = new Date();
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

type Sidecar = {
  test: Test;
  timestamp: string;
  endpoint: string;
  prompt: string;
  promptFile: string;
  inputs: Record<string, unknown>;
  parameters: Record<string, unknown>;
  result: string;
  requestId: string | null;
  httpStatus: number | null;
  billableUnits: string[];
  artifact: string | null;
  vendorResponse: unknown;
};

/**
 * Written on failure as well as success. A refusal's body is the most valuable
 * artifact the raw test produces, and twenty PNGs in a folder are
 * unattributable a week later without one of these beside each.
 */
async function writeSidecar(path: string, sidecar: Sidecar): Promise<void> {
  await writeFile(path, `${JSON.stringify(sidecar, null, 2)}\n`);
  console.log(`  sidecar:   ${path}`);
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function usage(): never {
  console.log(
    [
      "",
      "fal P1 spike — pick one or more tests. Nothing runs without one.",
      "",
      "  npm run spike:fal -w server -- sheet",
      "  npm run spike:fal -w server -- sheet,video",
      "  npm run spike:fal -w server -- pair,swap",
      "",
      "Run it from the repo ROOT, not from server/ — that is where the",
      "workspace is defined. Pass the test as a bare word: npm swallows",
      "--test=sheet as one of its own config flags and the script never",
      "sees it.",
      "",
      `  sheet   photos -> ${IMAGE_ENDPOINT}`,
      "          Needs: VENDOR_API_KEY and the photos named in CONFIG.photos",
      "          No ffmpeg, no source clip. Cheapest test. With sheet-wan.txt",
      "          the result is four panels in a row (face, front, side, back)",
      `          meant for sheet-split. Older sidecars say ${IMAGE_ENDPOINT_GPT_IMAGE_2};`,
      "          2.5 replaced it — same inputs, cheaper, sharper.",
      "",
      "  sheet-split",
      "          A sheet -> four PNGs in out/, one per panel. Local, free.",
      "          Needs: ffmpeg, and a sheet — SHEET_PATHS[0] or `sheet`",
      "                 earlier in the same list.",
      "          Wan reads separate references better than one grid. List the",
      "          four files in CONFIG.wan.references in the printed order;",
      "          the prompt preamble cites them as Image 1..4.",
      "",
      `  location  CONFIG.location.promptFile -> ${IMAGE_ENDPOINT_TEXT_TO_IMAGE}`,
      "          Needs: VENDOR_API_KEY. No inputs. About $0.04.",
      "          A scene plate — the place a source clip is filmed in. Put",
      "          the PNG in CONFIG.wan.referenceOnlyImages; generate.txt",
      "          cites it as Image 1 when wan-ref authors the clip.",
      "",
      "  sheet-seedream",
      "          The same photos and prompt -> bytedance/seedream/v5/pro/edit",
      "          Needs: VENDOR_API_KEY and CONFIG.photos",
      "          Seedance refused the gpt-image-2 sheet as a likeness of a",
      "          real person. ByteDance says it accepts references made by its",
      "          OWN models, so this asks whether the refusal is about",
      "          provenance rather than realism. Two ways to fail: refused, or",
      "          it returns a sheet that no longer looks like the person.",
      "          Look at it before running `video`.",
      "",
      "  video   sheet + source -> bytedance/seedance-2.5/reference-to-video",
      "          Needs: VENDOR_API_KEY, fixtures/source.mp4, ffprobe,",
      "                 and a sheet — either SHEET_PATHS[0] in this file, or",
      "                 `sheet` earlier in the same list.",
      "",
      "  raw     RAW photo + source -> the same video endpoint",
      "          Needs: VENDOR_API_KEY, CONFIG.photos[0],",
      "                 fixtures/source.mp4, ffprobe",
      "          Identical to `video` except the reference image is your real",
      "          photo. Tests whether Seedance actually refuses a real face —",
      "          the premise the character sheet exists to satisfy.",
      "",
      "  kling   the SAME sheet + source720.mp4 -> Kling o3 standard",
      "          Needs: VENDOR_API_KEY, SHEET_PATHS[0], fixtures/source720.mp4",
      "          Seedance refused a photoreal likeness from three different",
      "          sources. This asks whether that is ByteDance's policy or the",
      "          whole industry's. $0.126/s, so about $0.76 on a 6s clip —",
      "          and $0 if it refuses.",
      "",
      "  wan     CONFIG.wan.references + CONFIG.wan.source -> Wan 3.0 reference-to-video",
      "          Needs: VENDOR_API_KEY, the references, the source clip,",
      "                 ffprobe",
      "          Wan 3 has no edit endpoint. This is the same experiment as",
      "          `video` and `kling` — the clip goes in as Video 1 and the",
      "          prompt says to edit it. Prime 720p is $0.14/s, about $0.84",
      "          on a 6s clip. Run it twice: raw photos (moderation), then",
      "          the sheet-split panels (consistency), and compare.",
      "",
      "  wan-ref CONFIG.wan.referenceOnlyImages and NO source -> the same endpoint",
      "          Needs: VENDOR_API_KEY. References optional.",
      "          The AUTHORING call: generate.txt describes the whole scene",
      "          with a placeholder person, and a location plate (if any) is",
      "          Image 1. The output is the source clip the `wan` test then",
      "          edits. Same price per second; referenceOnlyDuration sets",
      "          the length. Point referenceOnlyImages at photos instead to",
      "          run it as the old likeness-without-a-source experiment.",
      "",
      "  pair    TWO+ sheets + a two-person source -> the video endpoint",
      "          Needs: SHEET_PATHS with at least two entries, and a source",
      "                 clip with two people in it.",
      "          Does @Image1 land on the person the prompt says it should?",
      "",
      "  swap    The same call as `pair`, references REVERSED.",
      "          Needs: the same things pair does.",
      "          The decisive one. Run it straight after pair and compare. If",
      "          the two outputs match, the model is matching people by",
      "          appearance and neither position nor your prompt's wording is",
      "          doing anything — which means per-person targeting does not",
      "          work and MVP is single-character templates.",
      "",
      "          Use two people of the SAME GENDER, similar age and build.",
      "          A man-and-woman pair maps correctly on appearance alone and",
      "          tells you nothing.",
      "",
      "Every test is a paid call. Outputs and JSON sidecars land in",
      "fixtures/out/, timestamped, never overwriting.",
      "",
    ].join("\n"),
  );
  process.exit(0);
}

/**
 * Takes the tests as a bare positional word: `-- sheet,video`.
 *
 * Not a --test= flag. npm parses `--key=value` as its own config even after
 * the `--` separator (it warns "Unknown cli config" and drops it), so the
 * script would never see it. Positionals pass through untouched. The flag form
 * is still accepted for anyone running node directly.
 */
function parseTests(): Test[] {
  const args = process.argv.slice(2);
  const flag = args.find((a) => a.startsWith("--test="));
  const positional = args.find((a) => !a.startsWith("-"));
  const raw = flag !== undefined ? flag.slice("--test=".length) : positional;
  if (raw === undefined) usage();

  /**
   * Commas or whitespace. PowerShell parses `sheet,sheet-split` as an array
   * and npm hands it back as one word, "sheet sheet-split".
   */
  const names = raw
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter((s) => s !== "");

  if (names.length === 0) usage();

  const selected: Test[] = [];
  for (const name of names) {
    if (!(TESTS as readonly string[]).includes(name)) {
      die(
        `Unknown test "${name}".\n\nValid tests: ${TESTS.join(", ")}\nRun with no arguments to see what each one needs.`,
      );
    }
    if (!selected.includes(name as Test)) selected.push(name as Test);
  }
  return selected;
}

// ---------------------------------------------------------------------------
// Preflight — per test, and all of it before any paid call
// ---------------------------------------------------------------------------

type Plan = {
  tests: Test[];
  photoPaths: string[];
  sourcePath: string | null;
  sourceDuration: number | null;
  sheetPaths: string[];
  sheetPrompt: string | null;
  editPrompt: string | null;
  klingSourcePath: string | null;
  klingSourceDuration: number | null;
  klingFrontalPath: string | null;
  klingReferencePaths: string[];
  wanSourcePath: string | null;
  wanSourceDuration: number | null;
  wanReferencePaths: string[];
  wanReferenceOnlyPaths: string[];
  wanEditPrompt: string | null;
  wanReferencePrompt: string | null;
  locationPrompt: string | null;
};

async function preflight(tests: Test[]): Promise<Plan> {
  const key = process.env.VENDOR_API_KEY;
  if (key === undefined || key.trim() === "") {
    die(
      [
        "VENDOR_API_KEY is empty.",
        "",
        "Put your fal key in the repo-root .env file:",
        "",
        "    VENDOR_API_KEY=your-fal-key-here",
        "",
        "The file is at CreatorApp/.env (gitignored). Copy .env.example if you",
        "do not have one yet. The key is read server-side only.",
      ].join("\n"),
    );
  }

  const anySheet = tests.some(isSheetTest);
  const needsPhotos = anySheet || tests.includes("raw");
  const needsSource = tests.some(isVideoTest);
  const needsPair = tests.includes("pair") || tests.includes("swap");
  const needsKling = tests.some(isKlingTest);
  const needsWan = tests.some(isWanTest);
  const needsWanSource = tests.includes("wan");

  /**
   * Each image model has its own bounds, so the size is checked against the
   * one that will actually be called. 1808x2256 satisfies both, which is the
   * point — a sheet generated at a different size would not be comparable.
   */
  const imageSizeLabel = tests.includes("sheet")
    ? checkImageSize(CONFIG.image.imageSize)
    : tests.includes("sheet-seedream")
      ? checkSeedreamImageSize(CONFIG.image.imageSize)
      : null;

  const sheetPrompt = anySheet
    ? await loadPrompt(CONFIG.sheetPromptFile, "sheet")
    : null;
  const editPrompt =
    needsSource || needsKling
      ? await loadPrompt(CONFIG.editPromptFile, "video/raw/kling")
      : null;
  const wanEditPrompt = needsWanSource
    ? await loadPrompt(CONFIG.wan.editPromptFile, "wan")
    : null;
  const wanReferencePrompt = tests.includes("wan-ref")
    ? await loadPrompt(CONFIG.wan.referencePromptFile, "wan-ref")
    : null;
  const locationPrompt = tests.includes("location")
    ? await loadPrompt(CONFIG.location.promptFile, "location")
    : null;

  let photoPaths: string[] = [];
  if (needsPhotos) {
    if (CONFIG.photos.length === 0) {
      die("CONFIG.photos is empty. Name at least one file in fixtures/.");
    }
    if (CONFIG.photos.length > 16) {
      die(
        `CONFIG.photos has ${CONFIG.photos.length} entries. gpt-image-2 accepts at most 16.`,
      );
    }
    photoPaths = CONFIG.photos.map((p) => resolve(FIXTURES, p));
    const missing: string[] = [];
    for (const p of photoPaths) {
      if (!(await exists(p))) missing.push(basename(p));
    }
    if (missing.length > 0) {
      die(
        [
          `Missing photo fixture(s): ${missing.join(", ")}`,
          "",
          `Put them in: ${FIXTURES}`,
          "",
          "    photo1.jpg — one real photo, face front-on and clearly visible",
          "",
          "Gitignored. See fixtures/README.md. Change CONFIG.photos to use",
          "different filenames or to feed several photos at once.",
        ].join("\n"),
      );
    }
  }

  let sheetPaths: string[] = [];
  if (needsPair) {
    if (SHEET_PATHS.length < 2) {
      die(
        [
          `pair/swap need at least two sheets. SHEET_PATHS has ${SHEET_PATHS.length}.`,
          "",
          "Set them at the top of this script:",
          "",
          "    const SHEET_PATHS = [",
          '      "out/20260907-190420-sheet.png",',
          '      "out/20260907-192230-sheet.png",',
          "    ];",
          "",
          "There is no fallback to generating them. The `sheet` test produces",
          "one sheet per invocation, so a second one cannot appear mid-run",
          "without a paid call you did not ask for. Run `sheet` twice, with",
          "different CONFIG.photos each time, then list both here.",
          "",
          "The two people must be the SAME GENDER and similar in age and build.",
          "A man-and-woman pair maps correctly on appearance alone, whether or",
          "not the model read the prompt — that is a false pass, and it is the",
          "one result that would send you off building on nothing.",
        ].join("\n"),
      );
    }
    if (SHEET_PATHS.length > IMAGE_COUNT_MAX) {
      die(
        `SHEET_PATHS has ${SHEET_PATHS.length} entries. Seedance accepts at most ${IMAGE_COUNT_MAX} reference images.`,
      );
    }

    sheetPaths = SHEET_PATHS.map((p) => resolve(FIXTURES, p));
    const missing: string[] = [];
    for (const p of sheetPaths) {
      if (!(await exists(p))) missing.push(p);
    }
    if (missing.length > 0) {
      die(
        [
          "SHEET_PATHS names file(s) that do not exist:",
          "",
          ...missing.map((p) => `    ${p}`),
          "",
          "Paths are relative to fixtures/. Generated sheets land in",
          `    ${OUT}`,
        ].join("\n"),
      );
    }
  } else if (
    tests.includes("video") ||
    tests.includes("sheet-split") ||
    (needsKling && CONFIG.kling.elementFrontal === null)
  ) {
    const consumer = tests.includes("video") ? "video" : "sheet-split";
    const first = SHEET_PATHS[0];
    if (first !== undefined) {
      const path = resolve(FIXTURES, first);
      if (!(await exists(path))) {
        die(
          [
            "SHEET_PATHS[0] points at a file that does not exist:",
            "",
            `    ${path}`,
            "",
            "Fix the path at the top of this script, or empty SHEET_PATHS and",
            "add `sheet` to the test list to generate a new one.",
          ].join("\n"),
        );
      }
      sheetPaths = [path];
    } else if (!anySheet) {
      die(
        [
          "This test needs a reference sheet, and there is no way to get one.",
          "",
          "Either set SHEET_PATHS at the top of this script to reuse a sheet",
          "you already generated:",
          "",
          '    const SHEET_PATHS = ["out/20260905-101500-sheet.png"];',
          "",
          "or generate a fresh one in the same run:",
          "",
          `    npm run spike:fal -w server -- sheet,${consumer}`,
          "",
          "Not falling back to an implicit image call — that would spend money",
          "you did not ask to spend.",
        ].join("\n"),
      );
    } else if (
      Math.max(tests.indexOf("sheet"), tests.indexOf("sheet-seedream")) >
      tests.indexOf(consumer)
    ) {
      die(
        `\`${consumer}\` is listed before the sheet test, so there is no sheet to use yet.\nReorder to \`sheet,${consumer}\`.`,
      );
    }
  }

  if (tests.includes("sheet-split")) {
    try {
      execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    } catch {
      die(
        [
          "ffmpeg not found on PATH.",
          "",
          "`sheet-split` cuts the sheet into panels with ffmpeg's crop filter.",
          "Install it (winget install Gyan.FFmpeg) and open a new terminal.",
        ].join("\n"),
      );
    }
  }

  let sourcePath: string | null = null;
  let sourceDuration: number | null = null;
  if (needsSource || needsKling || needsWan) {
    try {
      execFileSync("ffprobe", ["-version"], { stdio: "ignore" });
    } catch {
      die(
        [
          "ffprobe not found on PATH.",
          "",
          "The video and raw tests compare the returned video's duration",
          "against the source's, and Seedance's response has no duration",
          "field — so the only way to get it is to probe the file.",
          "",
          "Install ffmpeg (which ships ffprobe):",
          "",
          "    winget install Gyan.FFmpeg",
          "",
          "then open a new terminal so PATH refreshes. Alternatively run this",
          "inside the server container, whose image already has ffmpeg:",
          "",
          "    docker compose run --rm server npm run spike:fal -w server -- video",
          "",
          "The `sheet` test needs none of this — run that one on its own.",
        ].join("\n"),
      );
    }
  }

  if (needsSource) {
    sourcePath = resolve(FIXTURES, CONFIG.source);
    if (!(await exists(sourcePath))) {
      die(
        [
          `Missing source clip: ${CONFIG.source}`,
          "",
          `Put it in: ${FIXTURES}`,
          "",
          "    source.mp4 — a short clip, MP4 or MOV, a few seconds",
          "",
          "Gitignored. See fixtures/README.md.",
        ].join("\n"),
      );
    }

    sourceDuration = probeDuration(sourcePath);
    if (
      sourceDuration < SOURCE_MIN_SECONDS ||
      sourceDuration > SOURCE_MAX_SECONDS
    ) {
      die(
        [
          `${CONFIG.source} is ${sourceDuration.toFixed(2)}s.`,
          "",
          `Seedance accepts reference videos between ${SOURCE_MIN_SECONDS}s and ${SOURCE_MAX_SECONDS}s`,
          "and rejects anything else with a 422. Trim it and run again:",
          "",
          `    ffmpeg -i long.mp4 -t 6 -c copy server/scripts/fixtures/${CONFIG.source}`,
        ].join("\n"),
      );
    }
  }

  let klingSourcePath: string | null = null;
  let klingSourceDuration: number | null = null;
  let klingFrontalPath: string | null = null;
  const klingReferencePaths: string[] = [];
  if (needsKling) {
    if (CONFIG.kling.elementFrontal !== null) {
      klingFrontalPath = resolve(FIXTURES, CONFIG.kling.elementFrontal);
      for (const r of CONFIG.kling.elementReferences) {
        klingReferencePaths.push(resolve(FIXTURES, r));
      }

      if (klingReferencePaths.length > 3) {
        die(
          `CONFIG.kling.elementReferences has ${klingReferencePaths.length} entries. Kling accepts 1-3 additional angles.`,
        );
      }

      const missing: string[] = [];
      for (const p of [klingFrontalPath, ...klingReferencePaths]) {
        if (!(await exists(p))) missing.push(basename(p));
      }
      if (missing.length > 0) {
        die(
          [
            `Missing Kling element image(s): ${missing.join(", ")}`,
            "",
            `Put them in: ${FIXTURES}`,
            "",
            "These are the frontal view and 1-3 further angles of the person.",
            "Set CONFIG.kling.elementFrontal to null to fall back to sending",
            "SHEET_PATHS[0] as a plain style reference instead.",
          ].join("\n"),
        );
      }
    }

    klingSourcePath = resolve(FIXTURES, CONFIG.kling.source);
    if (!(await exists(klingSourcePath))) {
      die(
        [
          `Missing Kling source clip: ${CONFIG.kling.source}`,
          "",
          `Put it in: ${FIXTURES}`,
          "",
          "Kling needs every edge between 720 and 3840px, which source.mp4",
          "at 480x854 does not satisfy. Upscale it:",
          "",
          `    ffmpeg -i source.mp4 -vf "scale=720:1280:flags=lanczos" \\`,
          `           -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p \\`,
          `           -c:a copy ${CONFIG.kling.source}`,
        ].join("\n"),
      );
    }

    const { width, height } = probeDimensions(klingSourcePath);
    const shortest = Math.min(width, height);
    const longest = Math.max(width, height);
    if (shortest < KLING_EDGE_MIN || longest > KLING_EDGE_MAX) {
      die(
        [
          `${CONFIG.kling.source} is ${width}x${height}.`,
          "",
          `Kling requires every edge between ${KLING_EDGE_MIN} and ${KLING_EDGE_MAX}px.`,
          "Rescale it rather than paying for the rejection.",
        ].join("\n"),
      );
    }

    klingSourceDuration = probeDuration(klingSourcePath);
    if (
      klingSourceDuration < KLING_SOURCE_MIN_SECONDS ||
      klingSourceDuration > KLING_SOURCE_MAX_SECONDS
    ) {
      die(
        [
          `${CONFIG.kling.source} is ${klingSourceDuration.toFixed(2)}s.`,
          "",
          `Kling accepts ${KLING_SOURCE_MIN_SECONDS}-${KLING_SOURCE_MAX_SECONDS}s. Note this is NARROWER at the`,
          `bottom than Seedance's ${SOURCE_MIN_SECONDS}s, so a clip that is fine for one`,
          "can be rejected by the other.",
        ].join("\n"),
      );
    }
  }

  let wanSourcePath: string | null = null;
  let wanSourceDuration: number | null = null;
  let wanReferencePaths: string[] = [];
  let wanReferenceOnlyPaths: string[] = [];
  if (needsWan) {
    /**
     * `wan` cites people; `wan-ref` cites a place, or nothing. Both arrays
     * are checked whenever either test runs, so a stale path in the one not
     * in use today is caught today.
     */
    if (needsWanSource && CONFIG.wan.references.length === 0) {
      die(
        "CONFIG.wan.references is empty. Name at least one file in fixtures/.",
      );
    }
    for (const [name, list] of [
      ["references", CONFIG.wan.references],
      ["referenceOnlyImages", CONFIG.wan.referenceOnlyImages],
    ] as const) {
      if (list.length > WAN_REF_IMAGES_MAX) {
        die(
          `CONFIG.wan.${name} has ${list.length} entries. Wan accepts at most ${WAN_REF_IMAGES_MAX} reference images.`,
        );
      }
    }

    wanReferencePaths = CONFIG.wan.references.map((p) => resolve(FIXTURES, p));
    wanReferenceOnlyPaths = CONFIG.wan.referenceOnlyImages.map((p) =>
      resolve(FIXTURES, p),
    );
    const missing: string[] = [];
    for (const p of [...wanReferencePaths, ...wanReferenceOnlyPaths]) {
      if (!(await exists(p))) missing.push(basename(p));
    }
    if (missing.length > 0) {
      die(
        [
          `Missing Wan reference image(s): ${missing.join(", ")}`,
          "",
          `Put them in: ${FIXTURES}`,
          "",
          "These go in as Image 1..N, in array order. CONFIG.wan.references",
          "is for `wan` (the sheet panels or real photos);",
          "CONFIG.wan.referenceOnlyImages is for `wan-ref` (a location plate",
          "from the `location` test, or nothing).",
        ].join("\n"),
      );
    }

    /**
     * Both duration fields are checked up front, whichever test runs — a
     * typo in the one that is not in use today is a 422 on the day it is.
     */
    for (const [name, value] of [
      ["duration", CONFIG.wan.duration],
      ["referenceOnlyDuration", CONFIG.wan.referenceOnlyDuration],
    ] as const) {
      if (value === null || value === "match-source") continue;
      if (
        !Number.isInteger(value) ||
        value < WAN_DURATION_MIN ||
        value > WAN_DURATION_MAX
      ) {
        die(
          `CONFIG.wan.${name} is ${String(value)}. Wan takes an integer ${WAN_DURATION_MIN}-${WAN_DURATION_MAX}, or null for smart duration.`,
        );
      }
    }
  }

  if (needsWanSource) {
    wanSourcePath = resolve(FIXTURES, CONFIG.wan.source);
    if (!(await exists(wanSourcePath))) {
      die(
        [
          `Missing Wan source clip: ${CONFIG.wan.source}`,
          "",
          `Put it in: ${FIXTURES}`,
          "",
          "The Kling test's source720.mp4 works here too — see the ffmpeg",
          "command in CONFIG.kling.source to make one from source.mp4.",
        ].join("\n"),
      );
    }

    wanSourceDuration = probeDuration(wanSourcePath);
    if (wanSourceDuration > WAN_REF_VIDEO_SECONDS_MAX) {
      die(
        [
          `${CONFIG.wan.source} is ${wanSourceDuration.toFixed(2)}s.`,
          "",
          `Wan's reference clips may total at most ${WAN_REF_VIDEO_SECONDS_MAX}s. Trim it:`,
          "",
          `    ffmpeg -i long.mp4 -t 6 -c copy server/scripts/fixtures/${CONFIG.wan.source}`,
        ].join("\n"),
      );
    }

    const fps = probeFps(wanSourcePath);
    if (fps < WAN_REF_VIDEO_FPS_MIN) {
      die(
        [
          `${CONFIG.wan.source} is ${fps.toFixed(2)} fps.`,
          "",
          `Wan requires each reference clip to be at least ${WAN_REF_VIDEO_FPS_MIN} fps.`,
          "Re-encode it rather than paying for the rejection.",
        ].join("\n"),
      );
    }
  }

  await mkdir(OUT, { recursive: true });
  fal.config({ credentials: key, fetch: capturingFetch });

  console.log("Preflight OK.");
  console.log(`  tests:     ${tests.join(" -> ")}`);
  console.log(`  fixtures:  ${FIXTURES}`);
  console.log(`  output:    ${OUT}`);
  if (needsPhotos) {
    console.log(`  photos:    ${CONFIG.photos.join(", ")}`);
  }
  if (sheetPaths.length > 0) {
    console.log(
      `  sheets:    ${sheetPaths.map((p) => basename(p)).join(", ")} (SHEET_PATHS — no image call)`,
    );
  }
  if (sourceDuration !== null) {
    console.log(`  source:    ${CONFIG.source}, ${sourceDuration.toFixed(2)}s`);
  }
  if (klingSourceDuration !== null) {
    console.log(
      `  kling src: ${CONFIG.kling.source}, ${klingSourceDuration.toFixed(2)}s`,
    );
  }
  if (needsWan) {
    const rate = WAN_PRICE_PER_SECOND[CONFIG.wan.tier][CONFIG.wan.resolution];
    console.log(
      `  wan:       ${CONFIG.wan.tier} ${CONFIG.wan.resolution}, $${rate}/s`,
    );
    if (needsWanSource) {
      console.log(`  wan refs:  ${CONFIG.wan.references.join(", ")}`);
    }
    if (tests.includes("wan-ref")) {
      console.log(
        `  wan-ref:   ${CONFIG.wan.referenceOnlyImages.length === 0 ? "(no references — text only)" : CONFIG.wan.referenceOnlyImages.join(", ")}`,
      );
    }
    if (wanSourceDuration !== null) {
      console.log(
        `  wan src:   ${CONFIG.wan.source}, ${wanSourceDuration.toFixed(2)}s`,
      );
    }
  }
  if (sheetPrompt !== null) {
    console.log(`  prompt:    ${promptLabel(CONFIG.sheetPromptFile)}`);
  }
  if (imageSizeLabel !== null) {
    console.log(`  size:      ${imageSizeLabel}`);
  }
  if (editPrompt !== null) {
    console.log(`  prompt:    ${promptLabel(CONFIG.editPromptFile)}`);
  }
  if (wanEditPrompt !== null) {
    console.log(`  prompt:    ${promptLabel(CONFIG.wan.editPromptFile)}`);
  }
  if (wanReferencePrompt !== null) {
    console.log(`  prompt:    ${promptLabel(CONFIG.wan.referencePromptFile)}`);
  }
  if (locationPrompt !== null) {
    console.log(
      `  location:  ${promptLabel(CONFIG.location.promptFile)}, ${CONFIG.location.imageSize.width}x${CONFIG.location.imageSize.height} ${CONFIG.location.quality}`,
    );
  }

  return {
    tests,
    photoPaths,
    sourcePath,
    sourceDuration,
    sheetPaths,
    sheetPrompt,
    editPrompt,
    klingSourcePath,
    klingSourceDuration,
    klingFrontalPath,
    klingReferencePaths,
    wanSourcePath,
    wanSourceDuration,
    wanReferencePaths,
    wanReferenceOnlyPaths,
    wanEditPrompt,
    wanReferencePrompt,
    locationPrompt,
  };
}

// ---------------------------------------------------------------------------
// Test: sheet
// ---------------------------------------------------------------------------

function mimeOf(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

/**
 * Both sheet tests run through here. Same photos, same prompt, same output
 * size — only the endpoint and its parameter names differ, which is exactly
 * the property that makes the two sheets comparable. Seedream has no
 * `quality` or `background`; gpt-image-2 has no `enable_safety_checker`.
 */
async function runSheet(plan: Plan, test: SheetTest): Promise<string> {
  const seedream = test === "sheet-seedream";
  const endpoint = seedream ? IMAGE_ENDPOINT_SEEDREAM : IMAGE_ENDPOINT;

  const ts = stamp();
  const artifact = resolve(OUT, `${ts}-${test}.${CONFIG.image.outputFormat}`);
  const sidecarPath = resolve(OUT, `${ts}-${test}.json`);

  const prompt = plan.sheetPrompt;
  if (prompt === null)
    die("Internal: sheet test reached with no prompt loaded.");

  console.log(`\n${"=".repeat(72)}`);
  console.log(`TEST: ${test} — character sheet from real photo(s)`);
  console.log(`  endpoint: ${endpoint}`);
  console.log(`  photos:   ${CONFIG.photos.length}`);
  console.log(`  prompt:   ${promptLabel(CONFIG.sheetPromptFile)}`);
  if (seedream) {
    console.log("  asking:   will ByteDance's own model build this likeness,");
    console.log("            and will Seedance then accept its output?");
  }
  console.log("=".repeat(72));

  resetCost();

  const parameters = seedream
    ? {
        output_format: CONFIG.image.outputFormat,
        num_images: CONFIG.image.numImages,
        image_size: CONFIG.image.imageSize,
      }
    : {
        quality: CONFIG.image.quality,
        output_format: CONFIG.image.outputFormat,
        num_images: CONFIG.image.numImages,
        image_size: CONFIG.image.imageSize,
        background: CONFIG.image.background,
      };

  try {
    const imageUrls: string[] = [];
    for (const path of plan.photoPaths) {
      const blob = await openAsBlob(path, { type: mimeOf(path) });
      const url = await fal.storage.upload(blob);
      console.log(`  uploaded ${basename(path)} -> ${url}`);
      imageUrls.push(url);
    }

    const result = await fal.subscribe(endpoint, {
      input: {
        prompt,
        image_urls: imageUrls,
        ...parameters,
      },
      logs: true,
      onQueueUpdate: (update) => {
        if (update.status === "IN_PROGRESS") {
          for (const log of update.logs ?? []) {
            console.log(`  [fal] ${log.message}`);
          }
        }
      },
    });

    const sheetUrl = result.data.images?.[0]?.url;
    if (sheetUrl === undefined) {
      await writeSidecar(sidecarPath, {
        test,
        timestamp: ts,
        endpoint,
        prompt,
        promptFile: CONFIG.sheetPromptFile,
        inputs: { photos: plan.photoPaths },
        parameters,
        result: "FAIL",
        requestId: result.requestId,
        httpStatus: 200,
        billableUnits: [...billableUnits],
        artifact: null,
        vendorResponse: result.data,
      });
      die(`Sheet test returned no image. requestId ${result.requestId}`);
    }

    await download(sheetUrl, artifact);

    console.log(`\nTEST ${test}: PASS`);
    console.log(`  requestId: ${result.requestId}`);
    console.log(`  saved:     ${artifact}`);
    console.log(`  cost:      ${reportedCost()}`);

    await writeSidecar(sidecarPath, {
      test,
      timestamp: ts,
      endpoint,
      prompt,
      promptFile: CONFIG.sheetPromptFile,
      inputs: { photos: plan.photoPaths },
      parameters,
      result: "PASS",
      requestId: result.requestId,
      httpStatus: 200,
      billableUnits: [...billableUnits],
      artifact,
      vendorResponse: result.data,
    });

    console.log("\n  Look at the sheet before trusting the video test —");
    console.log("  'returned an image' and 'a usable character sheet' are");
    console.log("  not the same answer.");

    return artifact;
  } catch (err) {
    console.error(
      `\nTEST ${test}: FAIL${isRefusal(err) ? " — moderation refusal" : ""}`,
    );
    console.error(describeFalError(err));
    console.error(`  cost: ${reportedCost()}`);

    await writeSidecar(sidecarPath, {
      test,
      timestamp: ts,
      endpoint,
      prompt,
      promptFile: CONFIG.sheetPromptFile,
      inputs: { photos: plan.photoPaths },
      parameters,
      result: isRefusal(err) ? "FAIL_REFUSED" : "FAIL",
      requestId: requestIdOf(err),
      httpStatus: statusOf(err),
      billableUnits: [...billableUnits],
      artifact: null,
      vendorResponse: bodyOf(err),
    });

    console.error("\nStopping. Later tests are not attempted.");
    process.exit(1);
  }
}

// ---------------------------------------------------------------------------
// Test: sheet-split — local, free
// ---------------------------------------------------------------------------

/**
 * Cuts a sheet-wan.txt sheet into its four panels with ffmpeg's crop filter,
 * inset by SHEET_SPLIT_INSET so the border lines stay out. Writes
 * `<ts>-sheet-<panel>.png` for each of SHEET_PANELS, plus one sidecar naming
 * the sheet they came from — the crops are what gets sent to Wan, so they
 * need the same attribution a paid artifact gets.
 *
 * Fixed quarters, not border detection: the prompt asks for four equal
 * panels and the model has honoured that so far. If a sheet comes back with
 * uneven panels, look at the crops before sending them — a face with a
 * border down one side is a worse reference than no face at all.
 */
async function runSheetSplit(sheet: string): Promise<string[]> {
  const ts = stamp();
  const sidecarPath = resolve(OUT, `${ts}-sheet-split.json`);

  console.log(`\n${"=".repeat(72)}`);
  console.log("TEST: sheet-split — cut the sheet into Wan references");
  console.log(`  sheet:    ${basename(sheet)}`);
  console.log("=".repeat(72));

  const { width, height } = probeDimensions(sheet);
  const panelWidth = Math.floor(width / SHEET_PANELS.length);
  const insetX = Math.round(panelWidth * SHEET_SPLIT_INSET);
  const insetY = Math.round(height * SHEET_SPLIT_INSET);
  const cropWidth = panelWidth - 2 * insetX;
  const cropHeight = height - 2 * insetY;

  const artifacts: string[] = [];
  for (const [index, panel] of SHEET_PANELS.entries()) {
    const artifact = resolve(OUT, `${ts}-sheet-${panel}.png`);
    const x = index * panelWidth + insetX;
    execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-y",
        "-i",
        sheet,
        "-vf",
        `crop=${cropWidth}:${cropHeight}:${x}:${insetY}`,
        "-frames:v",
        "1",
        artifact,
      ],
      { stdio: "inherit" },
    );
    console.log(
      `  Image ${index + 1}  ${panel.padEnd(5)}  ${basename(artifact)}`,
    );
    artifacts.push(artifact);
  }

  await writeSidecar(sidecarPath, {
    test: "sheet-split",
    timestamp: ts,
    endpoint: "local: ffmpeg crop",
    prompt: "",
    promptFile: "",
    inputs: { sheet },
    parameters: {
      sheetSize: `${width}x${height}`,
      panels: [...SHEET_PANELS],
      inset: SHEET_SPLIT_INSET,
      crop: `${cropWidth}x${cropHeight}`,
    },
    result: "PASS",
    requestId: null,
    httpStatus: null,
    billableUnits: [],
    artifact: artifacts.map((a) => basename(a)).join(", "),
    vendorResponse: null,
  });

  console.log("\n  Paste these into CONFIG.wan.references in this order, then");
  console.log("  check each crop — a border down one edge means the model");
  console.log("  drew the panels unevenly and the sheet needs regenerating.");

  return artifacts;
}

// ---------------------------------------------------------------------------
// Test: location — a scene plate for the authoring call
// ---------------------------------------------------------------------------

/**
 * Text-to-image, no inputs: the place a source clip is filmed in, drawn from
 * `CONFIG.location.promptFile`. The plate goes into `wan-ref` as Image 1 via
 * CONFIG.wan.referenceOnlyImages so the clip is built around a place you
 * chose. It never goes into `wan` — by then the place is in Video 1.
 *
 * No moderation question here; nobody's face is involved. About $0.04.
 */
async function runLocation(plan: Plan): Promise<string> {
  const ts = stamp();
  const artifact = resolve(OUT, `${ts}-location.png`);
  const sidecarPath = resolve(OUT, `${ts}-location.json`);

  const prompt = plan.locationPrompt;
  if (prompt === null) die("Internal: location test reached with no prompt.");

  const endpoint = IMAGE_ENDPOINT_TEXT_TO_IMAGE;
  const parameters = {
    quality: CONFIG.location.quality,
    output_format: "png",
    num_images: 1,
    image_size: CONFIG.location.imageSize,
  };

  console.log(`\n${"=".repeat(72)}`);
  console.log("TEST: location — scene plate from text");
  console.log(`  endpoint: ${endpoint}`);
  console.log(`  prompt:   ${promptLabel(CONFIG.location.promptFile)}`);
  console.log(
    `  size:     ${CONFIG.location.imageSize.width}x${CONFIG.location.imageSize.height} ${CONFIG.location.quality}`,
  );
  console.log("=".repeat(72));

  resetCost();

  try {
    const result = await fal.subscribe(endpoint, {
      input: { prompt, ...parameters },
      logs: true,
      onQueueUpdate: (update) => {
        if (update.status === "IN_PROGRESS") {
          for (const log of update.logs ?? []) {
            console.log(`  [fal] ${log.message}`);
          }
        }
      },
    });

    const url = (result.data as { images?: { url?: string }[] }).images?.[0]
      ?.url;
    if (url === undefined) {
      await writeSidecar(sidecarPath, {
        test: "location",
        timestamp: ts,
        endpoint,
        prompt,
        promptFile: CONFIG.location.promptFile,
        inputs: {},
        parameters,
        result: "FAIL",
        requestId: result.requestId,
        httpStatus: 200,
        billableUnits: [...billableUnits],
        artifact: null,
        vendorResponse: result.data,
      });
      die(`Location test returned no image. requestId ${result.requestId}`);
    }

    await download(url, artifact);

    console.log("\nTEST location: PASS");
    console.log(`  requestId: ${result.requestId}`);
    console.log(`  saved:     ${artifact}`);
    console.log(`  cost:      ${reportedCost()}`);

    await writeSidecar(sidecarPath, {
      test: "location",
      timestamp: ts,
      endpoint,
      prompt,
      promptFile: CONFIG.location.promptFile,
      inputs: {},
      parameters,
      result: "PASS",
      requestId: result.requestId,
      httpStatus: 200,
      billableUnits: [...billableUnits],
      artifact,
      vendorResponse: result.data,
    });

    console.log(
      "\n  Put it in CONFIG.wan.referenceOnlyImages and run wan-ref.",
    );
    console.log("  Look at it first — a plate with a person in it will fight");
    console.log("  the placeholder character generate.txt describes.");

    return artifact;
  } catch (err) {
    console.error("\nTEST location: FAIL");
    console.error(describeFalError(err));
    console.error(`  cost: ${reportedCost()}`);

    await writeSidecar(sidecarPath, {
      test: "location",
      timestamp: ts,
      endpoint,
      prompt,
      promptFile: CONFIG.location.promptFile,
      inputs: {},
      parameters,
      result: isRefusal(err) ? "FAIL_REFUSED" : "FAIL",
      requestId: requestIdOf(err),
      httpStatus: statusOf(err),
      billableUnits: [...billableUnits],
      artifact: null,
      vendorResponse: bodyOf(err),
    });

    process.exit(1);
  }
}

// ---------------------------------------------------------------------------
// Tests: video and raw — the same call, one variable
// ---------------------------------------------------------------------------

/**
 * Every video test is a controlled comparison against the others: same
 * endpoint, same source clip, same parameters. Only one thing is ever allowed
 * to vary, and it is always `image_urls`.
 *
 *   video vs raw    a generated sheet, or the real photo it came from
 *   pair vs swap    the same two sheets, in one order or the reverse
 *
 * All four go through this one function so they cannot drift apart as
 * parameters get tuned. If two runs differ in any other respect, neither
 * result settles anything.
 *
 * `@ImageN` is numbered by position in this array, which is the whole reason
 * swap is worth running: reverse the array and the prompt's `@Image1` now
 * points at the other person. If the output does not change, nothing in the
 * prompt is being read positionally at all.
 */
function buildVideoInput(
  prompt: string,
  referenceImageUrls: string[],
  sourceUrl: string,
  sourceDuration: number,
): Record<string, unknown> {
  const duration =
    CONFIG.video.duration === "match-source"
      ? String(
          Math.min(
            DURATION_MAX,
            Math.max(DURATION_MIN, Math.round(sourceDuration)),
          ),
        )
      : CONFIG.video.duration;

  const input: Record<string, unknown> = {
    prompt,
    image_urls: referenceImageUrls,
    video_urls: [sourceUrl],
    duration,
    resolution: CONFIG.video.resolution,
    generate_audio: CONFIG.video.generateAudio,
    aspect_ratio: CONFIG.video.aspectRatio,
  };

  if (CONFIG.video.seed !== null) input["seed"] = CONFIG.video.seed;

  return input;
}

async function runVideoCall(
  test: VideoTest,
  referencePaths: string[],
  plan: Plan,
): Promise<void> {
  const ts = stamp();
  const artifact = resolve(OUT, `${ts}-${test}.mp4`);
  const sidecarPath = resolve(OUT, `${ts}-${test}.json`);

  const sourcePath = plan.sourcePath;
  const sourceDuration = plan.sourceDuration;
  if (sourcePath === null || sourceDuration === null) {
    die("Internal: video call reached without a probed source clip.");
  }

  const prompt = plan.editPrompt;
  if (prompt === null)
    die("Internal: video call reached with no prompt loaded.");

  console.log(`\n${"=".repeat(72)}`);
  if (test === "video") {
    console.log("TEST: video — does the SHEET clear Seedance's face filter?");
  } else if (test === "raw") {
    console.log("TEST: raw — does a REAL PHOTO get refused?");
    console.log(
      "  Same call as the video test. Only the reference image differs.",
    );
  } else if (test === "pair") {
    console.log("TEST: pair — do N references map to the right N people?");
    console.log("  References sent in authored order. @Image1 is the first.");
  } else {
    console.log("TEST: swap — the same call, references REVERSED.");
    console.log("  If the output matches `pair`, the model is matching people");
    console.log("  by appearance and is not reading position at all.");
  }
  console.log(`  endpoint:  ${VIDEO_ENDPOINT}`);
  referencePaths.forEach((p, i) => {
    console.log(`  @Image${i + 1}:   ${basename(p)}`);
  });
  console.log("=".repeat(72));

  resetCost();

  let input: Record<string, unknown> = {};

  try {
    const refUrls: string[] = [];
    for (const path of referencePaths) {
      const blob = await openAsBlob(path, { type: mimeOf(path) });
      const url = await fal.storage.upload(blob);
      console.log(`  uploaded ${basename(path)} -> ${url}`);
      refUrls.push(url);
    }

    const sourceBlob = await openAsBlob(sourcePath, { type: "video/mp4" });
    const sourceUrl = await fal.storage.upload(sourceBlob);
    console.log(`  uploaded ${basename(sourcePath)} -> ${sourceUrl}`);

    input = buildVideoInput(prompt, refUrls, sourceUrl, sourceDuration);
    console.log(`  duration:  "${input["duration"] as string}" (string enum)`);

    const result = await fal.subscribe(VIDEO_ENDPOINT, {
      input,
      logs: true,
      onQueueUpdate: (update) => {
        if (update.status === "IN_PROGRESS") {
          for (const log of update.logs ?? []) {
            console.log(`  [fal] ${log.message}`);
          }
        }
      },
    });

    const videoUrl = result.data.video?.url;
    if (videoUrl === undefined) {
      await writeSidecar(sidecarPath, {
        test,
        timestamp: ts,
        endpoint: VIDEO_ENDPOINT,
        prompt,
        promptFile: CONFIG.editPromptFile,
        inputs: { references: referencePaths, source: sourcePath },
        parameters: input,
        result: "FAIL",
        requestId: result.requestId,
        httpStatus: 200,
        billableUnits: [...billableUnits],
        artifact: null,
        vendorResponse: result.data,
      });
      die(`No video returned. requestId ${result.requestId}`);
    }

    await download(videoUrl, artifact);
    const outDuration = probeDuration(artifact);

    /**
     * `pair` and `swap` never record PASS. The call succeeding says nothing
     * about whether the right face landed on the right person, and a sidecar
     * that claims PASS is one you will trust a month later without having
     * checked. Only you can grade those two, by watching them.
     */
    const verdict =
      test === "raw"
        ? "RAW_PHOTO_ACCEPTED"
        : test === "video"
          ? "PASS"
          : "RETURNED_VIDEO_UNGRADED";

    if (test === "raw") {
      console.log("\nTEST raw: RAW_PHOTO_ACCEPTED");
      console.log("");
      console.log("  Seedance did NOT refuse a real photo.");
      console.log("");
      console.log("  This contradicts the premise in CLAUDE.md and");
      console.log("  docs/architecture.md that the sheet is mandatory because");
      console.log("  raw photos are rejected at the model layer. If that");
      console.log("  premise is wrong, the second paid call may be");
      console.log("  unnecessary and the cost model changes.");
      console.log("");
      console.log("  No docs have been touched. That call is yours.");
    } else {
      console.log(`\nTEST ${test}: RETURNED A VIDEO`);
      if (test === "pair" || test === "swap") {
        console.log("");
        console.log("  Not a pass. Nothing here checks WHICH face landed on");
        console.log("  which person — that is the whole question and only you");
        console.log("  can answer it. Watch the file, then compare pair and");
        console.log("  swap side by side.");
      }
    }

    console.log(`  requestId: ${result.requestId}`);
    console.log(`  seed:      ${result.data.seed}`);
    console.log(`  saved:     ${artifact}`);
    console.log(`  cost:      ${reportedCost()}`);
    console.log("");
    console.log(`  source duration: ${sourceDuration.toFixed(2)}s`);
    console.log(`  output duration: ${outDuration.toFixed(2)}s`);
    console.log(`  requested:       ${input["duration"] as string}s`);

    const drift = Math.abs(outDuration - sourceDuration);
    if (drift > 0.1) {
      console.log("");
      console.log(`  NOTE: durations differ by ${drift.toFixed(2)}s.`);
      console.log(
        "  In the real pipeline this is a duration_mismatch failure —",
      );
      console.log("  every FFmpeg overlay timing downstream would be wrong.");
    }

    await writeSidecar(sidecarPath, {
      test,
      timestamp: ts,
      endpoint: VIDEO_ENDPOINT,
      prompt,
      promptFile: CONFIG.editPromptFile,
      inputs: { references: referencePaths, source: sourcePath },
      parameters: input,
      result: verdict,
      requestId: result.requestId,
      httpStatus: 200,
      billableUnits: [...billableUnits],
      artifact,
      vendorResponse: {
        ...result.data,
        observedDurationSeconds: outDuration,
        sourceDurationSeconds: sourceDuration,
      },
    });
  } catch (err) {
    if (test === "raw") {
      const { verdict, reason } = classifyRaw(err);

      console.log(`\nTEST raw: ${verdict}`);
      console.log("");
      if (verdict === "FILTER_CONFIRMED") {
        console.log("  Seedance refused the real photo, for a named reason:");
        console.log("");
        console.log(`    ${reason}`);
        console.log("");
        console.log("  This is the confirmation the architecture assumes.");
        console.log("  The character sheet is doing real work.");
      } else {
        console.log("  The call failed, but NOT for a reason that proves the");
        console.log("  face filter rejected it:");
        console.log("");
        console.log(`    ${reason}`);
        console.log("");
        console.log("  This settles nothing. Fix the cause and run again.");
      }
      console.log("");
      console.log(describeFalError(err));
      console.log(`  cost: ${reportedCost()}`);

      await writeSidecar(sidecarPath, {
        test,
        timestamp: ts,
        endpoint: VIDEO_ENDPOINT,
        prompt,
        promptFile: CONFIG.editPromptFile,
        inputs: { references: referencePaths, source: sourcePath },
        parameters: input,
        result: verdict,
        requestId: requestIdOf(err),
        httpStatus: statusOf(err),
        billableUnits: [...billableUnits],
        artifact: null,
        vendorResponse: bodyOf(err),
      });

      if (verdict === "INCONCLUSIVE") process.exit(1);
      return;
    }

    console.error(
      `\nTEST ${test}: FAIL${isRefusal(err) ? " — moderation refusal" : ""}`,
    );
    console.error(describeFalError(err));
    console.error(`  cost: ${reportedCost()}`);

    await writeSidecar(sidecarPath, {
      test,
      timestamp: ts,
      endpoint: VIDEO_ENDPOINT,
      prompt,
      promptFile: CONFIG.editPromptFile,
      inputs: { references: referencePaths, source: sourcePath },
      parameters: input,
      result: isRefusal(err) ? "FAIL_REFUSED" : "FAIL",
      requestId: requestIdOf(err),
      httpStatus: statusOf(err),
      billableUnits: [...billableUnits],
      artifact: null,
      vendorResponse: bodyOf(err),
    });

    console.error("\nStopping. Later tests are not attempted.");
    process.exit(1);
  }
}

// ---------------------------------------------------------------------------
// Test: kling — the same reference, a different model family
// ---------------------------------------------------------------------------

/**
 * Seedance refused a photoreal likeness from three different sources. This
 * asks whether that is ByteDance's policy or the whole industry's, by sending
 * the SAME sheet to Kling with the same footage and an equivalent prompt.
 *
 * Kling's input shape differs from Seedance's in ways worth knowing:
 *   video_url   singular, not an array
 *   duration    absent on the edit endpoint — output length follows the source
 *   keep_audio  keeps the SOURCE's audio; it does not generate any
 *   elements    a first-class "character" input we are deliberately not using
 *               yet, so this call stays comparable to the Seedance ones
 */
async function runKlingCall(plan: Plan): Promise<void> {
  const ts = stamp();
  const artifact = resolve(OUT, `${ts}-kling.mp4`);
  const sidecarPath = resolve(OUT, `${ts}-kling.json`);

  const sourcePath = plan.klingSourcePath;
  const sourceDuration = plan.klingSourceDuration;
  if (sourcePath === null || sourceDuration === null) {
    die("Internal: kling test reached without a probed source clip.");
  }

  const prompt = plan.editPrompt;
  if (prompt === null) die("Internal: kling test reached with no prompt.");

  const tier = CONFIG.kling.tier;
  const endpoint = KLING_ENDPOINTS[tier];
  const rate = KLING_PRICE_PER_SECOND[tier];

  /**
   * Two ways to hand Kling a character, and they are not equivalent:
   * `elements` carries identity, `image_urls` only carries style. Preflight
   * has already resolved whichever this run uses.
   */
  const useElements = plan.klingFrontalPath !== null;
  const reference = plan.sheetPaths[0];
  if (!useElements && reference === undefined) {
    die("Internal: kling test reached with neither an element nor a sheet.");
  }

  /** What actually went in, for the sidecar, whichever path was taken. */
  const klingReferenceList = useElements
    ? [plan.klingFrontalPath as string, ...plan.klingReferencePaths]
    : [reference as string];

  console.log(`\n${"=".repeat(72)}`);
  console.log(
    `TEST: kling — ${tier} tier, ${useElements ? "@Element1" : "@Image1"}`,
  );
  console.log(`  endpoint:  ${endpoint}`);
  if (useElements) {
    console.log(`  frontal:   ${basename(plan.klingFrontalPath ?? "")}`);
    for (const p of plan.klingReferencePaths) {
      console.log(`  angle:     ${basename(p)}`);
    }
  } else {
    console.log(`  @Image1:   ${basename(reference ?? "")}`);
  }
  console.log(`  @Video1:   ${basename(sourcePath)}`);
  console.log(`  prompt:    ${promptLabel(CONFIG.editPromptFile)}`);
  console.log(
    `  price:     $${rate}/s — about $${(rate * sourceDuration).toFixed(2)} if it runs`,
  );
  console.log("=".repeat(72));

  resetCost();

  let input: Record<string, unknown> = {};

  try {
    const uploadImage = async (path: string): Promise<string> => {
      const blob = await openAsBlob(path, { type: mimeOf(path) });
      const url = await fal.storage.upload(blob);
      console.log(`  uploaded ${basename(path)} -> ${url}`);
      return url;
    };

    let frontalUrl: string | null = null;
    const angleUrls: string[] = [];
    let refUrl: string | null = null;

    if (useElements) {
      frontalUrl = await uploadImage(plan.klingFrontalPath as string);
      for (const p of plan.klingReferencePaths) {
        angleUrls.push(await uploadImage(p));
      }
    } else {
      refUrl = await uploadImage(reference as string);
    }

    const sourceBlob = await openAsBlob(sourcePath, { type: "video/mp4" });
    const sourceUrl = await fal.storage.upload(sourceBlob);
    console.log(`  uploaded ${basename(sourcePath)} -> ${sourceUrl}`);

    /**
     * Built as a typed literal rather than a loose record: the client knows
     * this endpoint's schema, so a typo in a field name is a compile error
     * instead of a 422. `input` is kept for the sidecar.
     */
    const klingInput = useElements
      ? {
          prompt,
          video_url: sourceUrl,
          elements: [
            {
              frontal_image_url: frontalUrl as string,
              reference_image_urls: angleUrls,
            },
          ],
          keep_audio: CONFIG.kling.keepAudio,
        }
      : {
          prompt,
          video_url: sourceUrl,
          image_urls: [refUrl as string],
          keep_audio: CONFIG.kling.keepAudio,
        };
    input = klingInput;

    const result = await fal.subscribe(endpoint, {
      input: klingInput,
      logs: true,
      onQueueUpdate: (update) => {
        if (update.status === "IN_PROGRESS") {
          for (const log of update.logs ?? []) {
            console.log(`  [fal] ${log.message}`);
          }
        }
      },
    });

    const videoUrl = result.data.video?.url;
    if (videoUrl === undefined) {
      await writeSidecar(sidecarPath, {
        test: "kling",
        timestamp: ts,
        endpoint,
        prompt,
        promptFile: CONFIG.editPromptFile,
        inputs: { references: klingReferenceList, source: sourcePath },
        parameters: input,
        result: "FAIL",
        requestId: result.requestId,
        httpStatus: 200,
        billableUnits: [...billableUnits],
        artifact: null,
        vendorResponse: result.data,
      });
      die(`No video returned. requestId ${result.requestId}`);
    }

    await download(videoUrl, artifact);
    const outDuration = probeDuration(artifact);

    console.log("\nTEST kling: ACCEPTED THE LIKENESS");
    console.log("");
    console.log("  Kling did not refuse a reference Seedance rejected three");
    console.log("  times. The filter is ByteDance's, not the industry's.");
    console.log("");
    console.log(`  requestId: ${result.requestId}`);
    console.log(`  saved:     ${artifact}`);
    console.log(`  cost:      ${reportedCost()}`);
    console.log("");
    console.log(`  source duration: ${sourceDuration.toFixed(2)}s`);
    console.log(`  output duration: ${outDuration.toFixed(2)}s`);

    const drift = Math.abs(outDuration - sourceDuration);
    if (drift > 0.1) {
      console.log("");
      console.log(`  NOTE: durations differ by ${drift.toFixed(2)}s.`);
      console.log(
        "  In the real pipeline this is a duration_mismatch failure.",
      );
    }

    console.log("");
    console.log("  Now watch it. Passing moderation is not the same as being");
    console.log("  usable — check the likeness, the wardrobe and whether his");
    console.log("  performance survived.");

    await writeSidecar(sidecarPath, {
      test: "kling",
      timestamp: ts,
      endpoint,
      prompt,
      promptFile: CONFIG.editPromptFile,
      inputs: { references: klingReferenceList, source: sourcePath },
      parameters: input,
      result: "ACCEPTED_UNGRADED",
      requestId: result.requestId,
      httpStatus: 200,
      billableUnits: [...billableUnits],
      artifact,
      vendorResponse: {
        ...result.data,
        observedDurationSeconds: outDuration,
        sourceDurationSeconds: sourceDuration,
      },
    });
  } catch (err) {
    const refused = isRefusal(err);
    console.error(
      `\nTEST kling: FAIL${refused ? " — moderation refusal" : ""}`,
    );
    if (refused) {
      console.error("");
      console.error("  Kling refuses the same likeness Seedance did. That");
      console.error("  points at an industry-wide policy rather than one");
      console.error("  vendor's, and stylization moves up the list.");
      console.error("");
    }
    console.error(describeFalError(err));
    console.error(`  cost: ${reportedCost()}`);

    await writeSidecar(sidecarPath, {
      test: "kling",
      timestamp: ts,
      endpoint,
      prompt,
      promptFile: CONFIG.editPromptFile,
      inputs: { references: klingReferenceList, source: sourcePath },
      parameters: input,
      result: refused ? "FAIL_REFUSED" : "FAIL",
      requestId: requestIdOf(err),
      httpStatus: statusOf(err),
      billableUnits: [...billableUnits],
      artifact: null,
      vendorResponse: bodyOf(err),
    });

    process.exit(1);
  }
}

// ---------------------------------------------------------------------------
// Tests: wan and wan-ref — one endpoint, with and without the source clip
// ---------------------------------------------------------------------------

/**
 * Wan's input shape, against the two already here:
 *   reference_image_urls   Image 1..N, up to 10 — the faces
 *   reference_video_urls   Video 1..N, up to 5 totalling 15s — the source,
 *                          present for `wan` and absent for `wan-ref`
 *   duration               an integer, or null for "the model decides"
 *   actual_prompt          in the RESPONSE: the prompt after the vendor's
 *                          rewrite. Seedance never showed us this.
 *
 * The client has no typed schema for this endpoint, so the input is a loose
 * record and a misspelt field is a 422 rather than a compile error. The names
 * above are copied from the OpenAPI document, checked 2026-09-11.
 */
async function runWanCall(test: WanTest, plan: Plan): Promise<void> {
  const ts = stamp();
  const artifact = resolve(OUT, `${ts}-${test}.mp4`);
  const sidecarPath = resolve(OUT, `${ts}-${test}.json`);

  const withSource = test === "wan";
  const sourcePath = plan.wanSourcePath;
  const sourceDuration = plan.wanSourceDuration;
  if (withSource && (sourcePath === null || sourceDuration === null)) {
    die("Internal: wan test reached without a probed source clip.");
  }

  const prompt = withSource ? plan.wanEditPrompt : plan.wanReferencePrompt;
  const promptFile = withSource
    ? CONFIG.wan.editPromptFile
    : CONFIG.wan.referencePromptFile;
  if (prompt === null) die(`Internal: ${test} test reached with no prompt.`);

  /**
   * `wan` cites the person (sheet panels or photos); `wan-ref` cites the
   * place, if any — it is the authoring call, and the person in it is a
   * placeholder the prompt describes.
   */
  const referencePaths = withSource
    ? plan.wanReferencePaths
    : plan.wanReferenceOnlyPaths;
  if (withSource && referencePaths.length === 0) {
    die("Internal: wan test reached with no references resolved.");
  }

  const tier = CONFIG.wan.tier;
  const endpoint = WAN_ENDPOINTS[tier];
  const rate = WAN_PRICE_PER_SECOND[tier][CONFIG.wan.resolution];

  /**
   * Resolved before the call so the price estimate and the sidecar agree on
   * what was asked for. `null` is the vendor's smart duration, and there is
   * then nothing to estimate against.
   */
  let duration: number | null;
  if (withSource) {
    duration =
      CONFIG.wan.duration === "match-source"
        ? Math.min(
            WAN_DURATION_MAX,
            Math.max(WAN_DURATION_MIN, Math.round(sourceDuration as number)),
          )
        : CONFIG.wan.duration;
  } else {
    duration = CONFIG.wan.referenceOnlyDuration;
  }

  console.log(`\n${"=".repeat(72)}`);
  if (withSource) {
    console.log(
      `TEST: wan — ${tier} ${CONFIG.wan.resolution}, edit of Video 1`,
    );
  } else {
    console.log(
      `TEST: wan-ref — ${tier} ${CONFIG.wan.resolution}, references only, no source`,
    );
  }
  console.log(`  endpoint:  ${endpoint}`);
  if (referencePaths.length === 0) {
    console.log("  images:    none — text-only generation");
  }
  referencePaths.forEach((p, i) => {
    console.log(`  Image ${i + 1}:   ${basename(p)}`);
  });
  if (withSource) {
    console.log(`  Video 1:   ${basename(sourcePath as string)}`);
  }
  console.log(`  prompt:    ${promptLabel(promptFile)}`);
  console.log(
    `  duration:  ${duration === null ? "null (model decides)" : `${duration}s`}`,
  );
  console.log(
    duration === null
      ? `  price:     $${rate}/s — length unknown until it returns`
      : `  price:     $${rate}/s — about $${(rate * duration).toFixed(2)} if it runs`,
  );
  console.log("=".repeat(72));

  resetCost();

  let input: Record<string, unknown> = {};

  try {
    const uploadImage = async (path: string): Promise<string> => {
      const blob = await openAsBlob(path, { type: mimeOf(path) });
      const url = await fal.storage.upload(blob);
      console.log(`  uploaded ${basename(path)} -> ${url}`);
      return url;
    };

    const referenceUrls: string[] = [];
    for (const p of referencePaths) {
      referenceUrls.push(await uploadImage(p));
    }

    input = {
      prompt,
      duration,
      resolution: CONFIG.wan.resolution,
      aspect_ratio: CONFIG.wan.aspectRatio,
      audio: CONFIG.wan.audio,
      enable_prompt_expansion: CONFIG.wan.promptExpansion,
      enable_thinking: CONFIG.wan.thinking,
    };
    if (CONFIG.wan.seed !== null) input["seed"] = CONFIG.wan.seed;
    if (referenceUrls.length > 0) input["reference_image_urls"] = referenceUrls;

    if (withSource) {
      const sourceBlob = await openAsBlob(sourcePath as string, {
        type: "video/mp4",
      });
      const sourceUrl = await fal.storage.upload(sourceBlob);
      console.log(
        `  uploaded ${basename(sourcePath as string)} -> ${sourceUrl}`,
      );
      input["reference_video_urls"] = [sourceUrl];
    }

    const result = await fal.subscribe(endpoint, {
      input,
      logs: true,
      onQueueUpdate: (update) => {
        if (update.status === "IN_PROGRESS") {
          for (const log of update.logs ?? []) {
            console.log(`  [fal] ${log.message}`);
          }
        }
      },
    });

    /**
     * Untyped endpoint, so the response is read defensively. The fields are
     * those of Wan30Output in the OpenAPI document.
     */
    const data = result.data as {
      video?: { url?: string; duration?: number | null };
      seed?: number;
      duration?: number;
      actual_prompt?: string | null;
    };

    const inputs = {
      references: referencePaths,
      source: withSource ? sourcePath : null,
    };

    const videoUrl = data.video?.url;
    if (videoUrl === undefined) {
      await writeSidecar(sidecarPath, {
        test,
        timestamp: ts,
        endpoint,
        prompt,
        promptFile,
        inputs,
        parameters: input,
        result: "FAIL",
        requestId: result.requestId,
        httpStatus: 200,
        billableUnits: [...billableUnits],
        artifact: null,
        vendorResponse: result.data,
      });
      die(`No video returned. requestId ${result.requestId}`);
    }

    await download(videoUrl, artifact);
    const outDuration = probeDuration(artifact);

    console.log(`\nTEST ${test}: ACCEPTED THE LIKENESS`);
    console.log("");
    console.log(`  requestId: ${result.requestId}`);
    console.log(`  seed:      ${data.seed ?? "(not reported)"}`);
    console.log(`  saved:     ${artifact}`);
    console.log(`  cost:      ${reportedCost()}`);
    console.log("");
    if (withSource) {
      console.log(
        `  source duration: ${(sourceDuration as number).toFixed(2)}s`,
      );
    }
    console.log(`  output duration: ${outDuration.toFixed(2)}s`);
    console.log(
      `  requested:       ${duration === null ? "null (model decided)" : `${duration}s`}`,
    );

    if (withSource) {
      const drift = Math.abs(outDuration - (sourceDuration as number));
      if (drift > 0.1) {
        console.log("");
        console.log(`  NOTE: durations differ by ${drift.toFixed(2)}s.`);
        console.log(
          "  In the real pipeline this is a duration_mismatch failure.",
        );
      }
    }

    /**
     * The one thing this vendor tells us that the others do not. If the
     * rewrite dropped "Edit Video 1", the model was never in editing mode
     * and the output is a generation — judge it as one.
     */
    console.log("");
    if (data.actual_prompt === undefined || data.actual_prompt === null) {
      console.log("  actual_prompt: (not returned)");
    } else if (data.actual_prompt.trim() === prompt) {
      console.log("  actual_prompt: identical to what was sent");
    } else {
      console.log("  actual_prompt: REWRITTEN by the vendor. What ran:");
      console.log("");
      for (const line of data.actual_prompt.split("\n")) {
        console.log(`    ${line}`);
      }
    }

    console.log("");
    console.log("  Now watch it. Passing moderation is not the same as being");
    console.log("  usable — check the likeness, the wardrobe and, for `wan`,");
    console.log("  whether the performance survived.");

    await writeSidecar(sidecarPath, {
      test,
      timestamp: ts,
      endpoint,
      prompt,
      promptFile,
      inputs,
      parameters: input,
      result: "ACCEPTED_UNGRADED",
      requestId: result.requestId,
      httpStatus: 200,
      billableUnits: [...billableUnits],
      artifact,
      vendorResponse: {
        ...(result.data as Record<string, unknown>),
        observedDurationSeconds: outDuration,
        sourceDurationSeconds: withSource ? sourceDuration : null,
      },
    });
  } catch (err) {
    const refused = isRefusal(err);
    console.error(
      `\nTEST ${test}: FAIL${refused ? " — moderation refusal" : ""}`,
    );
    if (refused) {
      console.error("");
      console.error("  Wan refuses the likeness Kling accepted. Read the");
      console.error("  vendor's words below before concluding anything —");
      console.error("  its refusal format has not been seen before.");
      console.error("");
    }
    console.error(describeFalError(err));
    console.error(`  cost: ${reportedCost()}`);

    await writeSidecar(sidecarPath, {
      test,
      timestamp: ts,
      endpoint,
      prompt,
      promptFile,
      inputs: {
        references: referencePaths,
        source: withSource ? sourcePath : null,
      },
      parameters: input,
      result: refused ? "FAIL_REFUSED" : "FAIL",
      requestId: requestIdOf(err),
      httpStatus: statusOf(err),
      billableUnits: [...billableUnits],
      artifact: null,
      vendorResponse: bodyOf(err),
    });

    process.exit(1);
  }
}

// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const tests = parseTests();
  const plan = await preflight(tests);

  let producedSheet: string | null = null;

  for (const test of plan.tests) {
    if (isSheetTest(test)) {
      producedSheet = await runSheet(plan, test);
    } else if (test === "sheet-split") {
      const sheet = producedSheet ?? plan.sheetPaths[0];
      if (sheet === null || sheet === undefined) {
        die("Internal: sheet-split reached with no sheet resolved.");
      }
      await runSheetSplit(sheet);
    } else if (test === "location") {
      await runLocation(plan);
    } else if (test === "video") {
      /**
       * A sheet generated in THIS run wins over SHEET_PATHS. Running
       * `sheet-seedream,video` should test the sheet you just made, not the
       * stale one named at the top of the file.
       */
      const sheet = producedSheet ?? plan.sheetPaths[0];
      if (sheet === null || sheet === undefined) {
        die("Internal: video test reached with no sheet resolved.");
      }
      await runVideoCall("video", [sheet], plan);
    } else if (isKlingTest(test)) {
      await runKlingCall(plan);
    } else if (isWanTest(test)) {
      await runWanCall(test, plan);
    } else if (test === "raw") {
      const photo = plan.photoPaths[0];
      if (photo === undefined) {
        die("Internal: raw test reached with no photo resolved.");
      }
      await runVideoCall("raw", [photo], plan);
    } else {
      if (plan.sheetPaths.length < 2) {
        die(`Internal: ${test} test reached with fewer than two sheets.`);
      }
      // swap is pair with the array reversed, and nothing else changed.
      const refs =
        test === "swap" ? [...plan.sheetPaths].reverse() : plan.sheetPaths;
      await runVideoCall(test, refs, plan);
    }
  }

  console.log(`\n${"=".repeat(72)}`);
  console.log(`Done: ${plan.tests.join(", ")}.`);
  console.log(`Artifacts and sidecars in ${OUT}`);
  console.log("Watch the output before calling anything answered — passing");
  console.log("moderation is not the same as being usable.");
  console.log(`${"=".repeat(72)}\n`);
}

await main();
