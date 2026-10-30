import { errorCodeSchema, moderationStatusSchema, type UploadUrlBody } from "@creator/shared";
import { jwtVerify, SignJWT } from "jose";
import { Types } from "mongoose";
import { Repo as CharacterRepo } from "../characters/repo.js";
import { DiskStorage } from "../storage/disk.js";
import { getStorage } from "../storage/index.js";
import { sessionSecret } from "../utils/auth.js";
import { BadRequestError, ConflictError, ForbiddenError } from "../utils/customErrors.js";
import { toIdString } from "../utils/ids.js";
import { Repo } from "./repo.js";
import type { AssetDoc, AssetResponse, UploadUrlResponse } from "./types.js";

const UPLOAD_URL_TTL_SECONDS = 15 * 60;

/**
 * Upload is two calls: `requestUpload` mints a URL the browser PUTs the file
 * to, and `confirm` is told it landed. The row exists from the first call
 * with `moderation: pending`, so nothing downstream can use a photo that was
 * never confirmed.
 *
 * Disk storage has no bucket to presign, so in dev the URL points back at
 * `PUT /api/assets/upload/:token` and `receiveUpload` writes the bytes
 * itself. The token plays the presigned signature: it names the key and the
 * content type, expires with the URL, and needs no cookie, so the browser
 * flow is the same in both environments. The route refuses on any other
 * storage, so production never takes photo bytes.
 */
export class Manager {
  /**
   * The URL is signed before the row is written, so a failed write leaves
   * only an unused URL. An upload that is never confirmed stays `pending`,
   * unusable, with its file if one arrived. Nothing sweeps those yet.
   */
  static async requestUpload(
    userId: Types.ObjectId,
    { contentType }: UploadUrlBody
  ): Promise<UploadUrlResponse> {
    const id = new Types.ObjectId();
    const extension = contentType.split("/")[1];
    const storageKey = `uploads/${userId.toHexString()}/${id.toHexString()}.${extension}`;
    const storage = getStorage();
    const uploadUrl =
      storage instanceof DiskStorage
        ? `${publicBaseUrl()}/api/assets/upload/${await signUpload(storageKey, contentType)}`
        : await storage.signedPutUrl(storageKey, contentType, UPLOAD_URL_TTL_SECONDS);
    await Repo.create({ _id: id, userId, storageKey });
    return {
      assetId: toIdString(id),
      uploadUrl,
      expiresAt: new Date(Date.now() + UPLOAD_URL_TTL_SECONDS * 1000).toISOString(),
    };
  }

  /** Whether this storage takes uploads through the API. Only disk does. */
  static acceptsDirectUpload(): boolean {
    return getStorage() instanceof DiskStorage;
  }

  /**
   * Dev only: the disk-storage stand-in for the presigned PUT. Like a
   * presigned URL, a bad or expired token and a content type other than the
   * one requested are both refused.
   */
  static async receiveUpload(token: string, bytes: Buffer, contentType: string): Promise<void> {
    const upload = await verifyUpload(token);
    if (!upload || upload.contentType !== contentType) {
      throw new ForbiddenError(errorCodeSchema.enum.forbidden);
    }
    await getStorage().putBytes(upload.storageKey, bytes, contentType);
  }

  /**
   * Marks moderation `ok` once the file is in storage. A placeholder: the
   * Rekognition moderation and quality call plugs in here, and until it
   * exists every confirmed photo counts as usable. Confirming twice returns
   * the photo unchanged. A presigned PUT has no size cap and stays open
   * after confirm; the Rekognition step owns both checks.
   */
  static async confirm(id: Types.ObjectId, userId: Types.ObjectId): Promise<AssetDoc> {
    const asset = await Repo.findById(id, userId);
    if (asset.moderation !== moderationStatusSchema.enum.pending) return asset;
    if (!(await getStorage().exists(asset.storageKey))) {
      throw new BadRequestError(errorCodeSchema.enum.upload_missing);
    }
    return (await Repo.confirm(id, userId)) ?? Repo.findById(id, userId);
  }

  /**
   * Hard delete, refused while a live character lists the photo: it is that
   * character's consent record. Storage goes first, so a crash in between
   * leaves a row pointing at nothing, never a face nothing points to. A
   * character created between the check and the delete keeps a dangling id:
   * its queued sheet fails fetching the photo, and a regenerate answers
   * `asset_not_found`.
   */
  static async deleteAsset(id: Types.ObjectId, userId: Types.ObjectId): Promise<void> {
    const [asset, inUse] = await Promise.all([
      Repo.findById(id, userId),
      CharacterRepo.usesAsset(id, userId),
    ]);
    if (inUse) throw new ConflictError(errorCodeSchema.enum.asset_in_use);
    await getStorage().delete(asset.storageKey);
    await Repo.deleteAsset(id, userId);
  }

  static toResponse(asset: AssetDoc): AssetResponse {
    return {
      _id: toIdString(asset._id),
      userId: toIdString(asset.userId),
      qualityPassed: asset.qualityPassed ?? null,
      moderation: asset.moderation,
      createdAt: asset.createdAt.toISOString(),
    };
  }
}

const UPLOAD_AUDIENCE = "asset-upload";

/**
 * Signed with the session secret. The audience keeps a session token from
 * passing as an upload token, and its subject, a key rather than an
 * ObjectId, keeps it from passing as a session.
 */
function signUpload(storageKey: string, contentType: string): Promise<string> {
  return new SignJWT({ contentType })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(storageKey)
    .setAudience(UPLOAD_AUDIENCE)
    .setExpirationTime(`${UPLOAD_URL_TTL_SECONDS}s`)
    .sign(sessionSecret());
}

async function verifyUpload(
  token: string
): Promise<{ storageKey: string; contentType: unknown } | null> {
  const key = sessionSecret();
  try {
    const { payload } = await jwtVerify(token, key, {
      algorithms: ["HS256"],
      audience: UPLOAD_AUDIENCE,
    });
    return payload.sub ? { storageKey: payload.sub, contentType: payload.contentType } : null;
  } catch {
    return null;
  }
}

function publicBaseUrl(): string {
  const base = process.env.PUBLIC_BASE_URL;
  if (!base) throw new Error("PUBLIC_BASE_URL is not set");
  return base.replace(/\/+$/, "");
}
