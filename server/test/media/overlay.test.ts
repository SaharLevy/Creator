import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type OverlayFont, overlayFontSchema, overlayPositionSchema } from "@creator/shared";
import {
  drawtextFilter,
  fontFileExists,
  posterFrame,
  renderExport,
} from "../../src/media/overlay.js";
import { probeDimensions, probeDuration } from "../../src/media/probe.js";

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "creator-overlay-"));
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "color=c=black:s=180x320:d=3.1:r=30",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=3.1",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    join(dir, "master.mp4"),
  ]);
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

const overlay = {
  line1: "נועם's: 100%",
  line2: "Christmas 2026",
  font: overlayFontSchema.enum.playfair,
  color: "#F5E6C8",
  position: overlayPositionSchema.enum["lower-third"],
  showAt: 1,
};

describe("overlay", () => {
  it("ships a font file for every name it accepts", () => {
    for (const font of overlayFontSchema.options) expect(fontFileExists(font)).toBe(true);
  });

  it("keeps the user's text out of the filter grammar and gates on showAt", () => {
    const filter = drawtextFilter(overlay, [String.raw`C:\tmp\l1.txt`, "/tmp/l2.txt"]);
    expect(filter).not.toContain("Noam");
    expect(filter).toContain(String.raw`textfile='C\:/tmp/l1.txt'`);
    expect(filter).toContain("expansion=none");
    expect(filter).toContain("enable='gte(t,1)'");
  });

  it("refuses an unknown font or a bad colour before touching ffmpeg", () => {
    const evil = { ...overlay, font: "../evil" as OverlayFont };
    expect(() => drawtextFilter(evil, ["a", "b"])).toThrow(/Unknown overlay font/);
    expect(() => drawtextFilter({ ...overlay, color: "red" }, ["a", "b"])).toThrow(/colour/);
  });

  it.each(overlayFontSchema.options)(
    "writes an export trimmed to length, drawn in %s",
    async (font) => {
      const out = join(dir, `export-${font}.mp4`);
      await renderExport({
        masterPath: join(dir, "master.mp4"),
        outPath: out,
        overlay: { ...overlay, font },
        durationSeconds: 3,
      });
      expect(await probeDuration(out)).toBeCloseTo(3, 1);
      expect(await probeDimensions(out)).toEqual({ width: 180, height: 320 });
    }
  );

  it("takes a poster frame from a video", async () => {
    const poster = join(dir, "poster.jpg");
    await posterFrame(join(dir, "master.mp4"), poster, 2);
    expect(existsSync(poster)).toBe(true);
    expect(await probeDimensions(poster)).toEqual({ width: 180, height: 320 });
  });
});
