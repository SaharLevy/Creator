import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type OverlayConfig, type OverlayFont, overlayConfigSchema } from "@creator/shared";
import { runMedia } from "./exec.js";

/**
 * A 15-second 720p encode takes well under a minute, and one frame for the
 * poster a second or two. Past these, ffmpeg is hung and is killed.
 */
const ENCODE_TIMEOUT_MS = 5 * 60 * 1000;
const FRAME_TIMEOUT_MS = 60 * 1000;

/**
 * Font names the overlay accepts, mapped to files in server/fonts/. A name
 * outside this map is refused, so a user can never point drawtext at an
 * arbitrary path. ffmpeg needs an explicit `fontfile` — the Windows build
 * has no fontconfig and crashes without one.
 */
const FONT_DIR =
  process.env.OVERLAY_FONT_DIR ?? resolve(dirname(fileURLToPath(import.meta.url)), "../../fonts");
export const FONTS: Record<OverlayFont, string> = {
  playfair: "PlayfairDisplay.ttf",
  "great-vibes": "GreatVibes.ttf",
  montserrat: "Montserrat-SemiBold.ttf",
  "bebas-neue": "BebasNeue.ttf",
};

/** The project's overlay style plus the two lines of text it draws. */
export type OverlaySpec = OverlayConfig & {
  line1: string;
  line2: string;
};

export interface ExportSpec {
  masterPath: string;
  outPath: string;
  overlay: OverlaySpec | null;
  /** The export is cut to exactly this length; Wan returns a frame or two over. */
  durationSeconds: number;
}

/**
 * Builds the drawtext filter from the overlay document — never hand-written.
 * The text itself is not put in the filter string at all: drawtext's
 * grammar treats quotes, colons and percent signs specially and a name can
 * contain any of them (or Hebrew). Each line goes to a UTF-8 file and the
 * filter says `textfile=`, with `expansion=none` so nothing inside is
 * interpreted. Two lines stacked at the chosen third of the frame, shown
 * from `showAt` via `enable='gte(t,N)'`. Sizes are fractions of frame
 * height so one config lands the same on 720p and 1080p. The font is
 * checked again although its type says it can't miss: repo updates skip
 * Mongoose validators, so a stored document could still name any path.
 */
export function drawtextFilter(overlay: OverlaySpec, textFiles: [string, string]): string {
  if (!Object.hasOwn(FONTS, overlay.font)) {
    throw new Error(`Unknown overlay font "${overlay.font}".`);
  }
  const file = FONTS[overlay.font];
  if (!overlayConfigSchema.shape.color.safeParse(overlay.color).success) {
    throw new Error(`Bad overlay colour "${overlay.color}".`);
  }
  const fontfile = filterPath(resolve(FONT_DIR, file));
  const y1 = { "upper-third": "h*0.20", centre: "h*0.47", "lower-third": "h*0.76" }[
    overlay.position
  ];
  const common = `fontfile='${fontfile}':expansion=none:fontcolor=${overlay.color}:borderw=2:bordercolor=black@0.5:x=(w-text_w)/2:enable='gte(t,${overlay.showAt})'`;
  const line1 = `drawtext=textfile='${filterPath(textFiles[0])}':fontsize=h*0.055:y=${y1}:${common}`;
  const line2 = `drawtext=textfile='${filterPath(textFiles[1])}':fontsize=h*0.035:y=${y1}+h*0.07:${common}`;
  return `${line1},${line2}`;
}

/**
 * master + overlay → export, trimmed to the authored length in the same
 * encode. Audio is copied through — Wan's track carries the lines.
 */
export async function renderExport(spec: ExportSpec): Promise<void> {
  const args = ["-v", "error", "-y", "-i", spec.masterPath, "-t", String(spec.durationSeconds)];
  let scratch: string | null = null;
  if (spec.overlay !== null) {
    scratch = await mkdtemp(join(tmpdir(), "creator-overlay-"));
    const files: [string, string] = [join(scratch, "line1.txt"), join(scratch, "line2.txt")];
    await writeFile(files[0], spec.overlay.line1, "utf8");
    await writeFile(files[1], spec.overlay.line2, "utf8");
    args.push("-vf", drawtextFilter(spec.overlay, files));
  }
  args.push(
    "-c:v",
    "libx264",
    "-preset",
    "medium",
    "-crf",
    "18",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-movflags",
    "+faststart",
    spec.outPath
  );
  try {
    await runMedia("ffmpeg", args, ENCODE_TIMEOUT_MS);
  } finally {
    if (scratch !== null) await rm(scratch, { recursive: true, force: true });
  }
}

/** One frame of the export for the share card. Taken after the text has appeared. */
export async function posterFrame(
  exportPath: string,
  outPath: string,
  atSeconds: number
): Promise<void> {
  await runMedia(
    "ffmpeg",
    [
      "-v",
      "error",
      "-y",
      "-ss",
      String(atSeconds),
      "-i",
      exportPath,
      "-frames:v",
      "1",
      "-q:v",
      "2",
      outPath,
    ],
    FRAME_TIMEOUT_MS
  );
}

export function fontFileExists(font: OverlayFont): boolean {
  return existsSync(resolve(FONT_DIR, FONTS[font]));
}

/** Windows paths carry a drive colon, which the filter parser reads as an option separator. */
function filterPath(path: string): string {
  return path.replace(/\\/g, "/").replace(/:/g, "\\:");
}
