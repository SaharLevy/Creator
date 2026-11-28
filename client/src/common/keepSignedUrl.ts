/**
 * Signed URLs live an hour. One is reused for a little under the
 * half-hour refresh, so a refresh that fires early still swaps it, and it
 * never expires on screen.
 */
const KEEP_MS = 25 * 60 * 1000;

/**
 * The first URL each file was signed with, and when. The server signs a new
 * URL on every fetch, so without this every picture or video on a polled page reloads
 * on each poll.
 */
const kept = new Map<string, { url: string; at: number }>();

/**
 * The URL `file` was first seen with while it is under half its life,
 * otherwise `url`. `file` names one stored file, such as a character's id
 * and generation: a new file needs a new name, or its old picture stays.
 */
export function keepSignedUrl(file: string, url: string): string {
  const now = Date.now();
  const earlier = kept.get(file);
  if (earlier && now - earlier.at < KEEP_MS) return earlier.url;
  kept.set(file, { url, at: now });
  return url;
}
