/**
 * Moderation probe. Narrows down WHY Seedance refused the character sheet.
 *
 * The `video` test came back:
 *
 *   HTTP 422  content_policy_violation on body.image_urls
 *   "The images or videos provided may contain likenesses of real people
 *    or other private information that cannot be processed."
 *   ctx.extra_info.reason = "partner_validation_failed"
 *
 * That is ByteDance's own filter, not fal's gateway, so switching gateway
 * cannot route around it. What it does NOT say is which input tripped it:
 * `loc` points at image_urls, but the message says "images or videos" and the
 * source clip has a photoreal man in it too.
 *
 * Four probes, each changing ONE thing from the call that failed.
 *
 * COST RULE: a refusal is billed 0 units, so every probe that gets refused is
 * free. Only a PASS costs money — and a pass already answers the question, so
 * this script STOPS at the first one. Everything after a pass would be spend
 * for information we just got.
 *
 * Run from the repo ROOT:
 *
 *   npm run probe:moderation -w server
 *
 * Delete this file once the answer is known. It is not part of the product.
 */

import { openAsBlob } from "node:fs";
import { access, mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { ApiError, ValidationError, fal } from "@fal-ai/client";

// ===========================================================================

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = resolve(HERE, "fixtures");
const OUT = resolve(FIXTURES, "out");

const VIDEO_ENDPOINT = "bytedance/seedance-2.5/reference-to-video";

/**
 * Pseudonymous and constant. Some partners gate moderation behaviour on the
 * caller identifying an end user; this is here to test that, not to identify
 * anybody. Never put a real email address in it.
 */
const END_USER_ID = "spike-probe-0001";

/** Shortest the enum allows. Nothing here is watched, so pay the minimum. */
const CHEAPEST_DURATION = "4";
const CHEAPEST_RESOLUTION = "480p";

type Probe = {
  name: string;
  /** The one thing this changes from the call that failed. */
  varies: string;
  /** What a refusal would prove. */
  ifRefused: string;
  /** What a pass would prove. */
  ifPassed: string;
  images: string[];
  video: string | null;
  prompt: string;
  endUserId: string | null;
};

const SHEET = resolve(OUT, "saharSheet.png");
const PORTRAIT = resolve(OUT, "saharPortrait.png");
const SOURCE = resolve(FIXTURES, "source.mp4");

/**
 * The control. The top 200px of source.mp4, scaled up — same footage, same
 * encoder, same colour grade, with both humans cropped out of frame. It varies
 * exactly one thing against probe 4: whether a person is visible.
 *
 * Rebuild it with:
 *   ffmpeg -i source.mp4 -t 5 -an -vf "crop=480:200:0:0,scale=960:400" \
 *          -c:v libx264 -pix_fmt yuv420p -r 24 nohuman.mp4
 */
const NO_HUMAN = resolve(FIXTURES, "nohuman.mp4");

const EDIT_PROMPT =
  "Edit @Video1.\n\n" +
  "In @Video1 a man sits on the RIGHT in a spaceship cockpit, beside a\n" +
  "chimpanzee on the left.\n\n" +
  "Replace that man with the man from @Image1 — his face, his hair, his beard,\n" +
  "his glasses, and his build and proportions.\n\n" +
  "He keeps what the man in @Video1 wears, and he keeps that man's performance\n" +
  "exactly: the same expressions at the same moments, the same head turns, the\n" +
  "same gaze, the same hand movements.\n\n" +
  "Change nothing else in @Video1.";

/**
 * Ordered by expected value, not by how interesting they are.
 *
 * Probe 1 first because a pass there is the render we actually wanted — the
 * only outcome in this file where spending money is a good result. Probes 3
 * and 4 are pure diagnostics whose output would be thrown away, so they sit
 * behind the two that could produce something useful.
 */
const PROBES: Probe[] = [
  {
    name: "1-enduser",
    varies: "identical to the failing call, plus end_user_id",
    ifRefused: "end_user_id is not what gates this. Rules it out for free.",
    ifPassed:
      "The call was missing an end-user identifier, nothing more. This is also the render we wanted.",
    images: [SHEET],
    video: SOURCE,
    prompt: EDIT_PROMPT,
    endUserId: END_USER_ID,
  },
  {
    name: "2-portrait",
    varies: "a single cropped portrait instead of the 8-panel sheet",
    ifRefused:
      "The grid layout is not the problem — a plain portrait of the same face is refused too.",
    ifPassed:
      "The 8-panel labelled sheet reads to the classifier as an identity dossier. Change the sheet FORMAT, not the architecture.",
    images: [PORTRAIT],
    video: SOURCE,
    prompt: EDIT_PROMPT,
    endUserId: END_USER_ID,
  },
  {
    name: "3-sheet-only",
    varies: "the sheet with NO source video",
    ifRefused:
      "The sheet alone trips the filter. The reference image is the trigger, definitively.",
    ifPassed:
      "The sheet alone is fine, so the SOURCE FOOTAGE is the suspect — a much bigger problem, because every template is footage like this.",
    images: [SHEET],
    video: null,
    prompt:
      "A man sits in a chair in a plain room, looking at the camera. He is the man from @Image1.",
    endUserId: END_USER_ID,
  },
  {
    name: "4-video-only",
    varies: "the source video with NO reference images",
    ifRefused:
      "Your source footage trips the filter on its own. Every template you author is affected, and the sheet was never the issue.",
    ifPassed:
      "The footage is clean, so the reference image is the trigger. Confirms probe 3 from the other direction.",
    images: [],
    video: SOURCE,
    prompt:
      "Edit @Video1. Keep everything exactly as it is — the same people, the same cockpit, the same camera movement, framing, lighting and cut.",
    endUserId: END_USER_ID,
  },
  {
    name: "5-nohuman",
    varies: "the SAME footage as probe 4, with both humans cropped out of frame",
    ifRefused:
      "Footage with nobody in it is refused too. That is not a likeness filter — something is wrong with the account, the endpoint or the request shape, and NONE of probes 1-4 mean what they appear to mean.",
    ifPassed:
      "The filter is specifically about human likeness. Probes 1-4 stand: this endpoint will not accept a photorealistic person in either slot, which is the product.",
    images: [],
    video: NO_HUMAN,
    prompt:
      "Edit @Video1. Keep everything exactly as it is — the same planet, the same camera movement, framing, lighting and cut.",
    endUserId: END_USER_ID,
  },
];

/**
 * Probes to run, as a comma-separated positional: `-- 5-nohuman`.
 * Omitted, everything runs. Repeating a probe that already refused is free,
 * but it costs time and re-uploads, so name the one you want.
 */
function selected(): Probe[] {
  const raw = process.argv.slice(2).find((a) => !a.startsWith("-"));
  if (raw === undefined) return PROBES;

  const names = raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");
  const chosen = PROBES.filter((p) => names.includes(p.name));
  if (chosen.length !== names.length) {
    die(`Unknown probe. Valid names: ${PROBES.map((p) => p.name).join(", ")}`);
  }
  return chosen;
}

// ---------------------------------------------------------------------------

let billableUnits: string[] = [];

const capturingFetch: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  const units = response.headers.get("x-fal-billable-units");
  if (units !== null) billableUnits.push(units);
  return response;
};

function die(message: string): never {
  console.error(`\n${message}\n`);
  process.exit(1);
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function mimeOf(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

function stamp(): string {
  const d = new Date();
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Same reasoning as the spike: a 422 body is the valuable artifact. */
function describe(err: unknown): string {
  if (err instanceof ValidationError) {
    return err.fieldErrors
      .map((e) => `    [${e.type}] ${e.loc.join(".")}: ${e.msg}`)
      .join("\n");
  }
  if (err instanceof ApiError) {
    return `    HTTP ${err.status}: ${JSON.stringify(err.body)}`;
  }
  return `    ${err instanceof Error ? err.message : String(err)}`;
}

function isPolicyRefusal(err: unknown): boolean {
  return (
    err instanceof ValidationError &&
    err.fieldErrors.some((e) => e.type === "content_policy_violation")
  );
}

// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const key = process.env.VENDOR_API_KEY;
  if (key === undefined || key.trim() === "") {
    die("VENDOR_API_KEY is empty. Put your fal key in the repo-root .env file.");
  }

  const probes = selected();

  for (const probe of probes) {
    for (const path of [...probe.images, probe.video]) {
      if (path !== null && !(await exists(path))) {
        die(`Missing fixture for probe ${probe.name}: ${path}`);
      }
    }
  }

  await mkdir(OUT, { recursive: true });
  fal.config({ credentials: key, fetch: capturingFetch });

  console.log("Moderation probe. Refusals are free; a pass stops the run.\n");

  /** Uploaded once and reused — re-uploading per probe changes nothing. */
  const urls = new Map<string, string>();
  async function upload(path: string, type: string): Promise<string> {
    const cached = urls.get(path);
    if (cached !== undefined) return cached;
    const blob = await openAsBlob(path, { type });
    const url = await fal.storage.upload(blob);
    urls.set(path, url);
    console.log(`  uploaded ${basename(path)}`);
    return url;
  }

  const totals: string[] = [];

  for (const probe of probes) {
    console.log(`\n${"=".repeat(72)}`);
    console.log(`PROBE ${probe.name}`);
    console.log(`  varies: ${probe.varies}`);
    console.log("=".repeat(72));

    billableUnits = [];

    const imageUrls: string[] = [];
    for (const p of probe.images) imageUrls.push(await upload(p, mimeOf(p)));
    const videoUrls: string[] =
      probe.video === null ? [] : [await upload(probe.video, "video/mp4")];

    const input: Record<string, unknown> = {
      prompt: probe.prompt,
      duration: CHEAPEST_DURATION,
      resolution: CHEAPEST_RESOLUTION,
      generate_audio: false,
      aspect_ratio: "auto",
    };
    if (imageUrls.length > 0) input["image_urls"] = imageUrls;
    if (videoUrls.length > 0) input["video_urls"] = videoUrls;
    if (probe.endUserId !== null) input["end_user_id"] = probe.endUserId;

    const ts = stamp();
    const sidecarPath = resolve(OUT, `${ts}-probe-${probe.name}.json`);

    let outcome: string;
    let vendorResponse: unknown;
    let passed = false;

    try {
      const result = await fal.subscribe(VIDEO_ENDPOINT, { input, logs: false });
      passed = true;
      outcome = "PASSED";
      vendorResponse = result.data;

      console.log("\n  PASSED — the vendor accepted this input.");
      console.log(`  ${probe.ifPassed}`);
      console.log(`  video: ${result.data.video?.url ?? "(none returned)"}`);
    } catch (err) {
      outcome = isPolicyRefusal(err) ? "REFUSED_POLICY" : "FAILED_OTHER";
      vendorResponse = err instanceof ApiError ? err.body : String(err);

      console.log(`\n  ${outcome}`);
      console.log(describe(err));
      if (outcome === "REFUSED_POLICY") {
        console.log(`\n  ${probe.ifRefused}`);
      } else {
        console.log("\n  Not a moderation decision. This probe settles nothing.");
      }
    }

    const units = billableUnits.length > 0 ? billableUnits.join("+") : "0";
    totals.push(`${probe.name}=${units}`);
    console.log(`  billable units: ${units}`);

    await writeFile(
      sidecarPath,
      `${JSON.stringify(
        {
          probe: probe.name,
          varies: probe.varies,
          timestamp: ts,
          endpoint: VIDEO_ENDPOINT,
          outcome,
          input,
          billableUnits,
          vendorResponse,
        },
        null,
        2,
      )}\n`,
    );
    console.log(`  sidecar: ${sidecarPath}`);

    if (passed) {
      console.log(
        "\nStopping: a pass answers the question, and every probe after it\nwould cost money to learn nothing new.",
      );
      break;
    }
  }

  console.log(`\n${"=".repeat(72)}`);
  console.log(`Billable units per probe: ${totals.join("  ")}`);
  console.log("Zeros are free refusals. Multiply any non-zero by the unit");
  console.log("price on the model's fal.ai page for dollars.");
  console.log(`${"=".repeat(72)}\n`);
}

await main();
