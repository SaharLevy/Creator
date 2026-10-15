import { type ExecFileException, execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/**
 * ffmpeg's exit status when a signal stopped it. ffmpeg catches SIGINT and
 * SIGTERM and exits with this rather than dying by the signal, so it means
 * someone stopped the process (a Ctrl+C, a shutdown), not a bad input. True
 * for the ffmpeg 5.1 the image installs (bookworm), where input errors exit
 * 1. From ffmpeg 7 the exit status is the error code's low byte, and an
 * error of -1 also exits 255: recheck this on a base-image bump.
 */
const FFMPEG_SIGNALLED_EXIT = 255;

/**
 * Runs ffmpeg or ffprobe with a time limit. One still running after
 * `timeoutMs` is hung and is killed, so it can't hold a finalize worker
 * forever. SIGKILL, because it can't be caught: the kill always reports a
 * signal, and `isLocalProcessFailure` reads it as ours.
 */
export function runMedia(command: string, args: string[], timeoutMs: number) {
  return execFileAsync(command, args, { timeout: timeoutMs, killSignal: "SIGKILL" });
}

/**
 * Whether a failed run is our fault rather than its input's. `execFile`'s
 * error says why: `code` is an errno name (`ENOENT`, `EMFILE`) when the
 * process never started and a number when it exited with an error;
 * `signal` is set when it was killed (a timeout, the OOM killer). An exit
 * of 255 is ffmpeg stopped by a signal it caught.
 */
export function isLocalProcessFailure(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const { code, signal } = err as ExecFileException;
  return typeof code === "string" || signal != null || code === FFMPEG_SIGNALLED_EXIT;
}
