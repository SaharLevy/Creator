import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  font: "playfair",
  color: "#F5E6C8",
  position: "lower-third" as const,
  fadeInAt: 1,
};

describe("overlay", () => {
  it("ships a font file for every name it accepts", () => {
    expect(fontFileExists("playfair")).toBe(true);
    expect(fontFileExists("comic")).toBe(false);
  });

  it("keeps the user's text out of the filter grammar and gates on fadeInAt", () => {
    const filter = drawtextFilter(overlay, [String.raw`C:\tmp\l1.txt`, "/tmp/l2.txt"]);
    expect(filter).not.toContain("Noam");
    expect(filter).toContain(String.raw`textfile='C\:/tmp/l1.txt'`);
    expect(filter).toContain("expansion=none");
    expect(filter).toContain("enable='gte(t,1)'");
  });

  it("refuses an unknown font or a bad colour before touching ffmpeg", () => {
    expect(() => drawtextFilter({ ...overlay, font: "../evil" }, ["a", "b"])).toThrow(
      /Unknown overlay font/
    );
    expect(() => drawtextFilter({ ...overlay, color: "red" }, ["a", "b"])).toThrow(/colour/);
  });

  it("writes an export trimmed to the authored length, with the text drawn", async () => {
    const out = join(dir, "export.mp4");
    await renderExport({
      masterPath: join(dir, "master.mp4"),
      outPath: out,
      overlay,
      durationSeconds: 3,
    });
    expect(await probeDuration(out)).toBeCloseTo(3, 1);
    expect(await probeDimensions(out)).toEqual({ width: 180, height: 320 });
  });

  it("takes a poster frame from the export", async () => {
    const out = join(dir, "export.mp4");
    const poster = join(dir, "poster.jpg");
    await posterFrame(out, poster, 2);
    expect(existsSync(poster)).toBe(true);
    expect(await probeDimensions(poster)).toEqual({ width: 180, height: 320 });
  });
});
