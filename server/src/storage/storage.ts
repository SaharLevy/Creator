/**
 * Object storage behind one interface, the same way the vendor sits behind
 * `VideoProvider`. Keys are paths (`uploads/<userId>/<assetId>.jpg`), never
 * URLs — a URL is minted at the point of use with a TTL and thrown away.
 *
 * Two adapters: `s3.ts` for Cloudflare R2 (S3-compatible, zero egress, which
 * matters because every share-link view is egress) and `disk.ts` for dev
 * and tests. On disk a "signed URL" is a `file://` path; the fal adapter
 * recognises those and uploads the bytes to the vendor's own temporary
 * storage, so a dev machine needs no bucket.
 */
export interface Storage {
  readonly name: string;
  /** Write a local file to `key`. Overwrites. */
  putFile(key: string, localPath: string, contentType: string): Promise<void>;
  /** Write bytes to `key`. Overwrites. */
  putBytes(key: string, bytes: Buffer, contentType: string): Promise<void>;
  /** Download `key` to a local file — finalize's first step, before anything expires. */
  getToFile(key: string, localPath: string): Promise<void>;
  /** A URL the vendor can GET for `ttlSeconds`. */
  signedGetUrl(key: string, ttlSeconds: number): Promise<string>;
  /**
   * A URL a browser can GET for `ttlSeconds`. On R2 the same as
   * `signedGetUrl`; on disk the two differ, because a browser can't open
   * the `file://` path the fal adapter needs. With `downloadAs` the browser
   * saves the file under that name instead of playing it.
   */
  signedBrowserUrl(key: string, ttlSeconds: number, downloadAs?: string): Promise<string>;
  /** A URL a browser can PUT one file to, for direct-to-storage upload. */
  signedPutUrl(key: string, contentType: string, ttlSeconds: number): Promise<string>;
  exists(key: string): Promise<boolean>;
  delete(key: string): Promise<void>;
  /** Every file under `prefix`, which `assertPrefix` checks. Safe to repeat. */
  deletePrefix(prefix: string): Promise<void>;
}

/**
 * A prefix names a folder (`projects/<id>/`): it ends in `/`, has at least
 * one segment, and no segment is empty, `.` or `..`. Anything else could
 * resolve to the root, and deleting it would delete the whole bucket.
 */
export function assertPrefix(prefix: string): void {
  const segments = prefix.split("/");
  const last = segments.pop();
  const isFolder =
    last === "" &&
    segments.length > 0 &&
    segments.every((s) => s !== "" && s !== "." && s !== "..");
  if (!isFolder) throw new Error(`Not a storage prefix: "${prefix}"`);
}
