import { access, copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { type JWTPayload, jwtVerify, SignJWT } from "jose";
import { z } from "zod";
import { sessionSecret } from "../utils/auth.js";
import { assertPrefix, type Storage } from "./storage.js";

/**
 * Keeps an upload token, a file token and a session token from passing as
 * one another: each has its own audience, a session has none, and a
 * session's subject is an ObjectId rather than a key.
 */
const tokenAudienceSchema = z.enum(["asset-upload", "storage-file"]);
type TokenAudience = z.infer<typeof tokenAudienceSchema>;

/**
 * Files under one root directory. Keys map straight to paths, so a key that
 * tries to climb out (`../`) is refused rather than resolved.
 *
 * "Signed" GET URLs are `file://` URLs with no expiry: the vendor cannot
 * fetch them, but the fal adapter uploads `file://` inputs itself.
 *
 * Upload and browser URLs imitate R2's presigned ones: `<base>/<token>`,
 * where the token is signed with the session secret and names the key and
 * the expiry (an upload token also the content type). The dev-only
 * `assets/devRouter.ts` and `projects/devRouter.ts` receive them and hand
 * the token back to `receiveUpload` and `fileFor`. Without a base (tests
 * that don't need one) those URLs are refused.
 */
export class DiskStorage implements Storage {
  readonly name = "disk";
  private readonly root: string;
  private readonly uploadUrlBase: string | null;
  private readonly fileUrlBase: string | null;

  constructor(
    root: string,
    uploadUrlBase: string | null = null,
    fileUrlBase: string | null = null
  ) {
    this.root = resolve(root);
    this.uploadUrlBase = uploadUrlBase?.replace(/\/+$/, "") ?? null;
    this.fileUrlBase = fileUrlBase?.replace(/\/+$/, "") ?? null;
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

  /** `downloadAs` is ignored: in dev the browser plays the file instead of saving it. */
  async signedBrowserUrl(key: string, ttlSeconds: number, _downloadAs?: string): Promise<string> {
    if (this.fileUrlBase === null) {
      throw new Error("DiskStorage has no file URL base; set PUBLIC_BASE_URL or use R2.");
    }
    return `${this.fileUrlBase}/${await signToken({}, key, tokenAudienceSchema.enum["storage-file"], ttlSeconds)}`;
  }

  async signedPutUrl(key: string, contentType: string, ttlSeconds: number): Promise<string> {
    if (this.uploadUrlBase === null) {
      throw new Error("DiskStorage has no upload URL base; set PUBLIC_BASE_URL or use R2.");
    }
    const token = await signToken(
      { contentType },
      key,
      tokenAudienceSchema.enum["asset-upload"],
      ttlSeconds
    );
    return `${this.uploadUrlBase}/${token}`;
  }

  /**
   * What R2 does on a presigned PUT: a bad or expired token, or a content
   * type other than the one signed, writes nothing and returns false.
   */
  async receiveUpload(token: string, bytes: Buffer, contentType: string): Promise<boolean> {
    const payload = await verifyToken(token, tokenAudienceSchema.enum["asset-upload"]);
    if (!payload?.sub || payload.contentType !== contentType) return false;
    await this.putBytes(payload.sub, bytes, contentType);
    return true;
  }

  /**
   * What R2 does on a presigned GET: the path a valid token names, or null
   * for a bad or expired token or a file that isn't there.
   */
  async fileFor(token: string): Promise<string | null> {
    const payload = await verifyToken(token, tokenAudienceSchema.enum["storage-file"]);
    if (!payload?.sub || !(await this.exists(payload.sub))) return null;
    return this.pathOf(payload.sub);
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

  async deletePrefix(prefix: string): Promise<void> {
    assertPrefix(prefix);
    await rm(this.pathOf(prefix), { recursive: true, force: true });
  }

  pathOf(key: string): string {
    const full = resolve(this.root, key);
    if (full !== this.root && !full.startsWith(this.root + sep)) {
      throw new Error(`Storage key escapes the root: ${key}`);
    }
    return full;
  }
}

function signToken(
  claims: JWTPayload,
  key: string,
  audience: TokenAudience,
  ttlSeconds: number
): Promise<string> {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(key)
    .setAudience(audience)
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(sessionSecret());
}

/** The payload of a valid, unexpired token for `audience`; null for anything else. */
async function verifyToken(token: string, audience: TokenAudience): Promise<JWTPayload | null> {
  try {
    const { payload } = await jwtVerify(token, sessionSecret(), {
      algorithms: ["HS256"],
      audience,
    });
    return payload;
  } catch {
    return null;
  }
}
