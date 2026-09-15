import { randomBytes } from "node:crypto";
import { Types } from "mongoose";
import { Repo as CharacterRepo } from "../characters/repo.js";
import { getStorage } from "../storage/index.js";
import { BadRequestError, ConflictError, NotFoundError } from "../utils/customErrors.js";
import { Repo } from "./repo.js";
import type { AssetDoc, AssetKind, AssetResponse, UploadUrlResponse } from "./types.js";

const UPLOAD_URL_TTL_SECONDS = 15 * 60;
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

const EXTENSION: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export interface UploadRequest {
  filename: string;
  contentType: string;
  kind: AssetKind;
}

/**
 * Upload is two calls: `requestUpload` mints a URL the browser PUTs the file
 * to, `confirm` is told it landed. The row exists from the first call with
 * `moderation: pending`, so nothing downstream can use a photo that has
 * not been confirmed.
 *
 * On disk storage there is no bucket to presign, so the URL points back at
 * `PUT /api/assets/:id/upload` and `receiveUpload` writes the bytes itself.
 * That path is dev-only by construction — it refuses when storage is not
 * disk — and keeps the browser flow identical in both environments.
 *
 * `confirm` marks moderation `ok` unconditionally for now: the Rekognition
 * quality and moderation pass is a later phase, and this is where it plugs
 * in. Until then every confirmed photo counts as usable.
 */
export class Manager {
  static async getOwned(id: string, userId: string | Types.ObjectId): Promise<AssetDoc> {
    const asset = await Repo.findById(id);
    if (asset === null || !asset.userId.equals(userId)) {
      throw new NotFoundError("Photo not found", "asset_not_found");
    }
    return asset;
  }

  static async requestUpload(
    userId: string | Types.ObjectId,
    input: UploadRequest
  ): Promise<UploadUrlResponse> {
    const ext = EXTENSION[input.contentType];
    if (ext === undefined) throw new BadRequestError("Unsupported image type", "bad_content_type");
    const storageKey = `uploads/${userId}/${randomBytes(8).toString("hex")}.${ext}`;
    const asset = await Repo.create({
      userId: new Types.ObjectId(userId),
      storageKey,
      kind: input.kind,
      angle: null,
      qualityChecks: null,
      moderation: "pending",
    });
    const storage = getStorage();
    const uploadUrl =
      storage.name === "disk"
        ? `${publicBaseUrl()}/api/assets/${asset._id}/upload`
        : await storage.signedPutUrl(storageKey, input.contentType, UPLOAD_URL_TTL_SECONDS);
    return {
      assetId: asset._id.toString(),
      uploadUrl,
      storageKey,
      expiresAt: new Date(Date.now() + UPLOAD_URL_TTL_SECONDS * 1000).toISOString(),
    };
  }

  static async receiveUpload(asset: AssetDoc, bytes: Buffer, contentType: string): Promise<void> {
    const storage = getStorage();
    if (storage.name !== "disk") {
      throw new NotFoundError("Direct upload is not available here", "not_found");
    }
    if (asset.moderation !== "pending") {
      throw new ConflictError("Photo already uploaded", "asset_already_confirmed");
    }
    if (bytes.length === 0 || bytes.length > MAX_UPLOAD_BYTES) {
      throw new BadRequestError("Image must be between 1 byte and 15 MB", "bad_upload_size");
    }
    if (EXTENSION[contentType] === undefined) {
      throw new BadRequestError("Unsupported image type", "bad_content_type");
    }
    await storage.putBytes(asset.storageKey, bytes, contentType);
  }

  static async confirm(asset: AssetDoc): Promise<AssetDoc> {
    if (asset.moderation !== "pending") return asset;
    if (!(await getStorage().exists(asset.storageKey))) {
      throw new BadRequestError("The file has not arrived yet", "upload_missing");
    }
    const updated = await Repo.setModeration(asset._id, "ok");
    if (updated === null) throw new NotFoundError("Photo not found", "asset_not_found");
    return updated;
  }

  /** Hard delete — but never from under a character that still lists it. */
  static async remove(asset: AssetDoc): Promise<void> {
    if (await CharacterRepo.usesAsset(asset._id)) {
      throw new ConflictError("A character uses this photo", "asset_in_use");
    }
    await getStorage().delete(asset.storageKey);
    await Repo.delete(asset._id);
  }

  static toResponse(asset: AssetDoc): AssetResponse {
    return {
      _id: asset._id.toString(),
      userId: asset.userId.toString(),
      storageKey: asset.storageKey,
      kind: asset.kind,
      angle: asset.angle ?? null,
      qualityChecks: asset.qualityChecks
        ? {
            sharpness: asset.qualityChecks.sharpness ?? null,
            brightness: asset.qualityChecks.brightness ?? null,
            faceCount: asset.qualityChecks.faceCount ?? null,
            eyesOpen: asset.qualityChecks.eyesOpen ?? null,
            sunglasses: asset.qualityChecks.sunglasses ?? null,
            passed: asset.qualityChecks.passed,
            failureReasons: [...asset.qualityChecks.failureReasons],
          }
        : null,
      moderation: asset.moderation,
      createdAt: asset.createdAt.toISOString(),
    };
  }
}

function publicBaseUrl(): string {
  return (process.env.PUBLIC_BASE_URL ?? "http://localhost:4000").replace(/\/+$/, "");
}
