import { access, copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import type { Storage } from "./storage.js";

/**
 * Files under one root directory. Keys map straight to paths, so a key that
 * tries to climb out (`../`) is refused rather than resolved.
 *
 * "Signed" URLs are `file://` URLs with no expiry: the vendor cannot fetch
 * them, but the fal adapter uploads `file://` inputs itself, and the browser
 * never sees one in dev because the client is not built yet. `signedPutUrl`
 * is unsupported — a direct-to-storage upload needs a real bucket, and the
 * upload route will grow a dev-only fallback when it exists.
 */
export class DiskStorage implements Storage {
  readonly name = "disk";
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  async putFile(key: string, localPath: string, _contentType: string): Promise<void> {
    const target = this.pathOf(key);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(localPath, target);
  }

  async putBytes(key: string, bytes: Buffer, _contentType: string): Promise<void> {
    const target = this.pathOf(key);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes);
  }

  async getToFile(key: string, localPath: string): Promise<void> {
    await mkdir(dirname(resolve(localPath)), { recursive: true });
    await copyFile(this.pathOf(key), localPath);
  }

  async signedGetUrl(key: string, _ttlSeconds: number): Promise<string> {
    return pathToFileURL(this.pathOf(key)).href;
  }

  async signedPutUrl(_key: string, _contentType: string, _ttlSeconds: number): Promise<string> {
    throw new Error("DiskStorage cannot mint upload URLs; use R2 for direct uploads.");
  }

  async exists(key: string): Promise<boolean> {
    try {
      await access(this.pathOf(key));
      return true;
    } catch {
      return false;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.pathOf(key), { force: true });
  }

  pathOf(key: string): string {
    const full = resolve(this.root, key);
    if (full !== this.root && !full.startsWith(this.root + sep)) {
      throw new Error(`Storage key escapes the root: ${key}`);
    }
    return full;
  }
}
