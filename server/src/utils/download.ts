import { createWriteStream } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

/** Well under the collect claim's ten minutes, so a hung download can't outlive its claim. */
const DOWNLOAD_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * Pulls a vendor output to a local file. Vendor URLs expire — some within
 * a day — so this runs before anything else in finalize. `file://` is
 * accepted so the fake provider can hand out fixtures.
 */
export async function downloadToFile(url: string, localPath: string): Promise<void> {
  await mkdir(dirname(resolve(localPath)), { recursive: true });
  if (url.startsWith("file://")) {
    await copyFile(fileURLToPath(url), localPath);
    return;
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!response.ok || response.body === null) {
    throw new Error(`Download failed: HTTP ${response.status} for ${url}`);
  }
  await pipeline(Readable.fromWeb(response.body as never), createWriteStream(localPath));
}
