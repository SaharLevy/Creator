import { z } from "zod";
import { runMedia } from "./exec.js";
import { probeDimensions } from "./probe.js";

/** One crop of one frame. Past this, ffmpeg is hung and is killed. */
const CROP_TIMEOUT_MS = 60 * 1000;

/**
 * The panel order is the citation order: the edit prompt says "Image 1 is
 * the face, Image 2-4 are the same man from the front, the side and the
 * back", and `characters.sheetKeys[]` is stored in this order.
 */
export const sheetPanelSchema = z.enum(["face", "front", "side", "back"]);

/** One sheet generation's files: the whole sheet, and its panels in `sheetPanelSchema` order. */
export interface SheetKeys {
  sheet: string;
  panels: string[];
}

/** Fraction of each panel trimmed on every edge so the border lines stay out. */
const INSET = 0.02;

/**
 * Cuts a four-panel sheet into its panels with ffmpeg's crop filter. Fixed
 * quarters, not border detection — the sheet prompt asks for four equal
 * panels and the model has honoured that. A face with a border down one
 * side is a worse reference than no face at all, so a sheet with uneven
 * panels is regenerated rather than split cleverly.
 *
 * Writes `<outDir>/<panel>.png` and returns the paths in `sheetPanelSchema`
 * order. The crops run one at a time: in parallel, one failing would leave
 * the others holding the sheet open while the caller deletes it.
 */
export async function splitSheet(sheetPath: string, outDir: string): Promise<string[]> {
  const panels = sheetPanelSchema.options;
  const { width, height } = await probeDimensions(sheetPath);
  const panelWidth = Math.floor(width / panels.length);
  const insetX = Math.round(panelWidth * INSET);
  const insetY = Math.round(height * INSET);
  const cropWidth = panelWidth - 2 * insetX;
  const cropHeight = height - 2 * insetY;

  const paths: string[] = [];
  for (const [index, panel] of panels.entries()) {
    const out = `${outDir}/${panel}.png`;
    const x = index * panelWidth + insetX;
    await runMedia(
      "ffmpeg",
      [
        "-v",
        "error",
        "-y",
        "-i",
        sheetPath,
        "-vf",
        `crop=${cropWidth}:${cropHeight}:${x}:${insetY}`,
        "-frames:v",
        "1",
        out,
      ],
      CROP_TIMEOUT_MS
    );
    paths.push(out);
  }
  return paths;
}

/**
 * Where a sheet generation lives in storage. One function, so the job that
 * writes a sheet and the retention sweep that deletes it can't disagree.
 * A generation's keys are fixed, so collecting the same sheet twice writes
 * the same files rather than new ones.
 */
export function sheetStorageKeys(characterId: string, generation: number): SheetKeys {
  const prefix = `characters/${characterId}/g${generation}`;
  return {
    sheet: `${prefix}/sheet.png`,
    panels: sheetPanelSchema.options.map((panel) => `${prefix}/${panel}.png`),
  };
}
