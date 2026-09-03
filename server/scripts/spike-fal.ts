/**
 * Throwaway P1 spike. Answers the two questions in CLAUDE.md's "Current state"
 * and nothing else:
 *
 *   1. Does the image model accept a real photo and return a usable sheet?
 *   2. Does that sheet clear Seedance's face filter?
 *
 * Deliberately NOT wired into server/src/video/. The VideoProvider adapter is
 * written after these answers, not before. Delete this file once they're known.
 *
 * Run: npm run spike:fal -w server
 */

import { execFileSync } from "node:child_process";
import { openAsBlob } from "node:fs";
import { access, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { ApiError, ValidationError, fal } from "@fal-ai/client";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = resolve(HERE, "fixtures");

const PHOTO = resolve(FIXTURES, "photo.jpg");
const SOURCE = resolve(FIXTURES, "source.mp4");
const SHEET_OUT = resolve(FIXTURES, "sheet.png");
const VIDEO_OUT = resolve(FIXTURES, "output.mp4");

/**
 * Verified against fal's OpenAPI on 2026-09-04. Neither carries a `fal-ai/`
 * prefix — `fal-ai/gpt-image-2/edit-image` and
 * `fal-ai/bytedance/seedance-2.5/reference-to-video` both 404.
 */
const IMAGE_ENDPOINT = "openai/gpt-image-2/edit";
const VIDEO_ENDPOINT = "bytedance/seedance-2.5/reference-to-video";

/** Seedance rejects reference videos outside this window with a 422. */
const SOURCE_MIN_SECONDS = 1.8;
const SOURCE_MAX_SECONDS = 30.2;

/** `duration` is a string enum, "4".."30". A number is a 422. */
const DURATION_MIN = 4;
const DURATION_MAX = 30;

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

/** Clears the meter so each step reports only its own calls. */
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
 * refusal text, which is the one thing this spike exists to capture.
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
  return `  ${err instanceof Error ? err.stack ?? err.message : String(err)}`;
}

/** True when fal's moderation layer refused, as opposed to a bad request. */
function isRefusal(err: unknown): boolean {
  return (
    err instanceof ValidationError &&
    err.fieldErrors.some((e) => e.type === "content_policy_violation")
  );
}

function fail(step: string, err: unknown): never {
  console.error(`\n${step}: FAIL${isRefusal(err) ? " — moderation refusal" : ""}`);
  console.error(describeFalError(err));
  console.error(`  cost: ${reportedCost()}`);
  console.error("\nStopping. Later steps are not attempted.");
  process.exit(1);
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
 * `duration_mismatch` question can only be answered by probing the file we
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

// ---------------------------------------------------------------------------
// Preflight — everything that can be wrong before a paid call is made
// ---------------------------------------------------------------------------

/** Returns the source clip's duration, which step 2 needs. */
async function preflight(): Promise<number> {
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

  const missing: string[] = [];
  if (!(await exists(PHOTO))) missing.push("photo.jpg  — one real photo, face front-on and clearly visible");
  if (!(await exists(SOURCE))) missing.push("source.mp4 — a short source clip, a few seconds");

  if (missing.length > 0) {
    die(
      [
        "Missing fixture file(s).",
        "",
        `Put them in: ${FIXTURES}`,
        "",
        ...missing.map((m) => `    ${m}`),
        "",
        "Both are gitignored. See fixtures/README.md.",
      ].join("\n"),
    );
  }

  try {
    execFileSync("ffprobe", ["-version"], { stdio: "ignore" });
  } catch {
    die(
      [
        "ffprobe not found on PATH.",
        "",
        "Step 2 compares the returned video's duration against the source's,",
        "and Seedance's response does not include a duration field — so the",
        "only way to get it is to probe the downloaded file.",
        "",
        "Install ffmpeg (which ships ffprobe):",
        "",
        "    winget install Gyan.FFmpeg",
        "",
        "then open a new terminal so PATH refreshes. Alternatively run this",
        "script inside the server container, whose image already has ffmpeg:",
        "",
        "    docker compose run --rm server npm run spike:fal -w server",
      ].join("\n"),
    );
  }

  const sourceDuration = probeDuration(SOURCE);
  if (sourceDuration < SOURCE_MIN_SECONDS || sourceDuration > SOURCE_MAX_SECONDS) {
    die(
      [
        `source.mp4 is ${sourceDuration.toFixed(2)}s.`,
        "",
        `Seedance accepts reference videos between ${SOURCE_MIN_SECONDS}s and ${SOURCE_MAX_SECONDS}s`,
        "and rejects anything else with a 422. Trim it and run again:",
        "",
        "    ffmpeg -i long.mp4 -t 6 -c copy server/scripts/fixtures/source.mp4",
      ].join("\n"),
    );
  }

  fal.config({ credentials: key, fetch: capturingFetch });

  console.log("Preflight OK.");
  console.log(`  fixtures:  ${FIXTURES}`);
  console.log(`  source.mp4 duration: ${sourceDuration.toFixed(2)}s`);
  return sourceDuration;
}

// ---------------------------------------------------------------------------
// Step 1 — can we make a character sheet at all?
// ---------------------------------------------------------------------------

const SHEET_PROMPT = [
  "A character sheet reference portrait of this person.",
  "Clean head-and-shoulders portrait, neutral expression, looking straight at",
  "the camera, even soft lighting with no harsh shadows, plain flat background.",
  "Preserve their facial features, hair and skin tone exactly.",
].join(" ");

async function stepOne(): Promise<string> {
  console.log("\n" + "=".repeat(72));
  console.log("STEP 1 — character sheet from a real photo");
  console.log(`  endpoint: ${IMAGE_ENDPOINT}`);
  console.log("=".repeat(72));

  resetCost();

  try {
    const photoBlob = await openAsBlob(PHOTO, { type: "image/jpeg" });
    const photoUrl = await fal.storage.upload(photoBlob);
    console.log(`  uploaded photo.jpg -> ${photoUrl}`);

    const result = await fal.subscribe(IMAGE_ENDPOINT, {
      input: {
        prompt: SHEET_PROMPT,
        image_urls: [photoUrl],
        quality: "high",
        output_format: "png",
        num_images: 1,
      },
      logs: true,
      onQueueUpdate: (update) => {
        if (update.status === "IN_PROGRESS") {
          for (const log of update.logs ?? []) console.log(`  [fal] ${log.message}`);
        }
      },
    });

    const sheetUrl = result.data.images?.[0]?.url;
    if (sheetUrl === undefined) {
      die(
        `Step 1 returned no image. requestId ${result.requestId}\n` +
          JSON.stringify(result.data, null, 2),
      );
    }

    await download(sheetUrl, SHEET_OUT);

    console.log("\nSTEP 1: PASS");
    console.log(`  requestId: ${result.requestId}`);
    console.log(`  saved:     ${SHEET_OUT}`);
    console.log(`  cost:      ${reportedCost()}`);
    console.log("\n  Look at the sheet before trusting step 2 — 'a returned image'");
    console.log("  and 'a usable character sheet' are not the same answer.");

    return sheetUrl;
  } catch (err) {
    fail("STEP 1", err);
  }
}

// ---------------------------------------------------------------------------
// Step 2 — does that sheet clear Seedance's face filter?
// ---------------------------------------------------------------------------

/**
 * Phrased as an EDIT of @Video1. Worded as a generation the same endpoint
 * silently builds a new clip around the references instead of editing the
 * footage — same 200, wrong output. @Image and @Video are numbered per array,
 * so @Video1 is video_urls[0] no matter how many images are attached.
 */
const EDIT_PROMPT = [
  "Edit @Video1.",
  "Keep every shot, camera movement, framing, lighting and cut of @Video1",
  "exactly as it is, and change only the face of the person on screen so that",
  "it is the face from @Image1.",
  "Do not re-time, re-frame or regenerate the footage — this is a face",
  "replacement applied to @Video1, nothing else.",
].join(" ");

async function stepTwo(sheetUrl: string, sourceDuration: number): Promise<void> {
  const requested = String(
    Math.min(DURATION_MAX, Math.max(DURATION_MIN, Math.round(sourceDuration))),
  );

  console.log("\n" + "=".repeat(72));
  console.log("STEP 2 — does the sheet clear Seedance's face filter?");
  console.log(`  endpoint: ${VIDEO_ENDPOINT}`);
  console.log(`  duration: "${requested}" (string enum, from a ${sourceDuration.toFixed(2)}s source)`);
  console.log("=".repeat(72));

  resetCost();

  try {
    const sourceBlob = await openAsBlob(SOURCE, { type: "video/mp4" });
    const sourceUrl = await fal.storage.upload(sourceBlob);
    console.log(`  uploaded source.mp4 -> ${sourceUrl}`);

    const result = await fal.subscribe(VIDEO_ENDPOINT, {
      input: {
        prompt: EDIT_PROMPT,
        image_urls: [sheetUrl],
        video_urls: [sourceUrl],
        duration: requested,
        resolution: "480p",
        generate_audio: false,
      },
      logs: true,
      onQueueUpdate: (update) => {
        if (update.status === "IN_PROGRESS") {
          for (const log of update.logs ?? []) console.log(`  [fal] ${log.message}`);
        }
      },
    });

    const videoUrl = result.data.video?.url;
    if (videoUrl === undefined) {
      die(
        `Step 2 returned no video. requestId ${result.requestId}\n` +
          JSON.stringify(result.data, null, 2),
      );
    }

    await download(videoUrl, VIDEO_OUT);
    const outDuration = probeDuration(VIDEO_OUT);

    console.log("\nSTEP 2: PASS");
    console.log(`  requestId: ${result.requestId}`);
    console.log(`  seed:      ${result.data.seed}`);
    console.log(`  saved:     ${VIDEO_OUT}`);
    console.log(`  cost:      ${reportedCost()}`);
    console.log("");
    console.log(`  source duration: ${sourceDuration.toFixed(2)}s`);
    console.log(`  output duration: ${outDuration.toFixed(2)}s`);
    console.log(`  requested:       ${requested}s`);

    const drift = Math.abs(outDuration - sourceDuration);
    if (drift > 0.1) {
      console.log("");
      console.log(`  NOTE: durations differ by ${drift.toFixed(2)}s.`);
      console.log("  In the real pipeline this is a duration_mismatch failure —");
      console.log("  every FFmpeg overlay timing downstream would be wrong.");
    }
  } catch (err) {
    fail("STEP 2", err);
  }
}

// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const sourceDuration = await preflight();
  const sheetUrl = await stepOne();
  await stepTwo(sheetUrl, sourceDuration);

  console.log("\n" + "=".repeat(72));
  console.log("Both steps passed. Watch the output before calling either");
  console.log("question answered — passing moderation is not the same as");
  console.log("being usable.");
  console.log("=".repeat(72) + "\n");
}

await main();
