import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

/**
 * ffprobe wrappers. Async because the worker runs several jobs at once and a
 * blocking probe would stall the others. ffmpeg/ffprobe are installed in the
 * server image (see server/Dockerfile) and on the dev machine.
 */

export async function probeDuration(path: string): Promise<number> {
  const { stdout } = await run("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    path,
  ]);
  const seconds = Number.parseFloat(stdout.trim());
  if (!Number.isFinite(seconds)) throw new Error(`ffprobe could not read a duration from ${path}`);
  return seconds;
}

export async function probeDimensions(path: string): Promise<{ width: number; height: number }> {
  const { stdout } = await run("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=width,height",
    "-of",
    "csv=p=0",
    path,
  ]);
  const [width, height] = stdout.trim().split(",").map(Number);
  if (
    width === undefined ||
    height === undefined ||
    !Number.isFinite(width) ||
    !Number.isFinite(height)
  ) {
    throw new Error(`ffprobe could not read dimensions from ${path}`);
  }
  return { width, height };
}

/** ffprobe reports the rate as a fraction ("30000/1001"); it is divided out here. */
export async function probeFps(path: string): Promise<number> {
  const { stdout } = await run("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=r_frame_rate",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    path,
  ]);
  const [num, den] = stdout.trim().split("/").map(Number);
  if (
    num === undefined ||
    !Number.isFinite(num) ||
    (den !== undefined && (!Number.isFinite(den) || den === 0))
  ) {
    throw new Error(`ffprobe could not read a frame rate from ${path}`);
  }
  return den === undefined ? num : num / den;
}
