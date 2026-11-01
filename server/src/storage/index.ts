import { DiskStorage } from "./disk.js";
import { S3Storage } from "./s3.js";
import type { Storage } from "./storage.js";

export type { Storage } from "./storage.js";

/**
 * One instance for the process. `S3_BUCKET` set means R2 (or any S3);
 * unset means the local-disk adapter rooted at `STORAGE_DISK_ROOT`, which
 * defaults to `server/.storage` and is gitignored; its upload and browser
 * URLs point at `PUBLIC_BASE_URL`, where `assets/devRouter.ts` and
 * `projects/devRouter.ts` receive them. Resolved lazily so a test can
 * install its own before anything asks.
 */
let instance: Storage | null = null;

export function getStorage(): Storage {
  if (instance === null) instance = createStorage();
  return instance;
}

export function setStorage(storage: Storage | null): void {
  instance = storage;
}

function createStorage(): Storage {
  const bucket = process.env.S3_BUCKET;
  if (!bucket) {
    const base = process.env.PUBLIC_BASE_URL?.replace(/\/+$/, "");
    return new DiskStorage(
      process.env.STORAGE_DISK_ROOT ?? ".storage",
      base ? `${base}/api/assets/upload` : null,
      base ? `${base}/api/projects/files` : null
    );
  }

  const required = [
    "S3_ENDPOINT",
    "S3_REGION",
    "S3_ACCESS_KEY_ID",
    "S3_SECRET_ACCESS_KEY",
  ] as const;
  for (const name of required) {
    if (!process.env[name]) throw new Error(`${name} is not set but S3_BUCKET is`);
  }
  return new S3Storage({
    endpoint: process.env.S3_ENDPOINT as string,
    region: process.env.S3_REGION as string,
    bucket,
    accessKeyId: process.env.S3_ACCESS_KEY_ID as string,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY as string,
  });
}
