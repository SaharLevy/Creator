import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { probeDimensions, probeDuration } from "../../src/media/probe.js";
import { sheetPanelSchema, splitSheet } from "../../src/media/sheetSplit.js";

/**
 * Real ffmpeg, tiny inputs. A 400x200 sheet is four 100x200 panels, each a
 * different solid colour, so a crop landing in the wrong panel would show
 * up as the wrong colour â€” checked by dimensions here, the colour is the
 * eyeball check when a real sheet is split.
 */
let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "creator-sheet-"));
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "color=c=red:s=100x200",
    "-f",
    "lavfi",
    "-i",
    "color=c=green:s=100x200",
    "-f",
    "lavfi",
    "-i",
    "color=c=blue:s=100x200",
    "-f",
    "lavfi",
    "-i",
    "color=c=white:s=100x200",
    "-filter_complex",
    "[0][1][2][3]hstack=4",
    "-frames:v",
    "1",
    join(dir, "sheet.png"),
  ]);
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "color=c=black:s=64x64:d=2:r=30",
    "-pix_fmt",
    "yuv420p",
    join(dir, "clip.mp4"),
  ]);
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("splitSheet", () => {
  it("writes four panels in citation order, inset from the borders", async () => {
    const paths = await splitSheet(join(dir, "sheet.png"), dir);
    expect(paths.map((p) => p.split("/").pop())).toEqual(
      sheetPanelSchema.options.map((p) => `${p}.png`)
    );
    for (const p of paths) {
      const { width, height } = await probeDimensions(p);
      expect(width).toBe(96);
      expect(height).toBe(192);
    }
  });
});

describe("probe", () => {
  it("reads a clip's duration", async () => {
    expect(await probeDuration(join(dir, "clip.mp4"))).toBeCloseTo(2, 1);
  });

  it("throws on a file that is not media", async () => {
    await expect(probeDuration(join(dir, "missing.mp4"))).rejects.toThrow();
  });
});
