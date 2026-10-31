import { access, copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { type JWTPayload, jwtVerify, SignJWT } from "jose";
import { sessionSecret } from "../utils/auth.js";
import type { Storage } from "./storage.js";

/**
 * Keeps an upload token from passing as a session token, and a session token
 * from passing as an upload token: a session has no audience, and its
 * subject is an ObjectId rather than a key.
 */
const UPLOAD_AUDIENCE = "asset-upload";

/**
 * Files under one root directory. Keys map straight to paths, so a key that
 * tries to climb out (`../`) is refused rather than resolved.
 *
 * "Signed" GET URLs are `file://` URLs with no expiry: the vendor cannot
 * fetch them, but the fal adapter uploads `file://` inputs itself.
 *
 * Upload URLs imitate R2's presigned PUT: `<uploadUrlBase>/<token>`, where
 * the token is signed with the session secret and names the key, the
 * content type and the expiry. The dev-only `assets/devRouter.ts` receives
 * the PUT and hands the token back to `receiveUpload`. Without an
 * `uploadUrlBase` (tests that don't upload) upload URLs are refused.
 */
export class DiskStorage implements Storage {
  readonly name = "disk";
  private readonly root: string;
  private readonly uploadUrlBase: string | null;

  constructor(root: string, uploadUrlBase: string | null = null) {
    this.root = resolve(root);
    this.uploadUrlBase = uploadUrlBase?.replace(/\/+$/, "") ?? null;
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

  async signedPutUrl(key: string, contentType: string, ttlSeconds: number): Promise<string> {
    if (this.uploadUrlBase === null) {
      throw new Error("DiskStorage has no upload URL base; set PUBLIC_BASE_URL or use R2.");
    }
    const token = await new SignJWT({ contentType })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(key)
      .setAudience(UPLOAD_AUDIENCE)
      .setExpirationTime(`${ttlSeconds}s`)
      .sign(sessionSecret());
    return `${this.uploadUrlBase}/${token}`;
  }

  /**
   * What R2 does on a presigned PUT: a bad or expired token, or a content
   * type other than the one signed, writes nothing and returns false.
   */
  async receiveUpload(token: string, bytes: Buffer, contentType: string): Promise<boolean> {
    const key = sessionSecret();
    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, key, {
        algorithms: ["HS256"],
        audience: UPLOAD_AUDIENCE,
      }));
    } catch {
      return false;
    }
    if (!payload.sub || payload.contentType !== contentType) return false;
    await this.putBytes(payload.sub, bytes, contentType);
    return true;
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
