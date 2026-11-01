import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  assetSchema,
  characterConsent,
  errorCodeSchema,
  moderationStatusSchema,
  uploadUrlResponseSchema,
} from "@creator/shared";
import { Types } from "mongoose";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { Asset } from "../../src/assets/model.js";
import { Repo as CharacterRepo } from "../../src/characters/repo.js";
import { DiskStorage } from "../../src/storage/disk.js";
import { type Storage, setStorage } from "../../src/storage/index.js";
import { User } from "../../src/users/model.js";
import { SESSION_COOKIE, signSession } from "../../src/utils/auth.js";
import { useMongo } from "../setup/mongo.js";

/**
 * `/api/assets` through the whole app: a real session cookie, in-memory
 * Mongo, and disk storage in a temp folder, which is the dev upload path.
 * One test swaps in a bucket-like fake to check the dev route refuses.
 */
process.env.SESSION_SECRET = "test-secret-at-least-thirty-two-bytes";
process.env.ENABLE_DEV_UPLOAD = "true";

useMongo();

const app = createApp();
const UPLOAD_URL_BASE = "http://api.test/api/assets/upload/";
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

let dir: string;
let storage: DiskStorage;

/** Stands in for R2: mints URLs, and records any bytes written through it. */
class BucketStorage implements Storage {
  readonly name = "bucket";
  readonly written: string[] = [];
  async putFile(): Promise<void> {}
  async putBytes(key: string): Promise<void> {
    this.written.push(key);
  }
  async getToFile(): Promise<void> {}
  async signedGetUrl(key: string): Promise<string> {
    return `https://bucket.test/get/${key}`;
  }
  async signedBrowserUrl(key: string): Promise<string> {
    return `https://bucket.test/get/${key}`;
  }
  async signedPutUrl(key: string): Promise<string> {
    return `https://bucket.test/put/${key}`;
  }
  async exists(): Promise<boolean> {
    return false;
  }
  async delete(): Promise<void> {}
  async deletePrefix(): Promise<void> {}
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "creator-assets-"));
});

beforeEach(() => {
  rmSync(join(dir, "storage"), { recursive: true, force: true });
  storage = new DiskStorage(join(dir, "storage"), UPLOAD_URL_BASE);
  setStorage(storage);
});

afterAll(() => {
  setStorage(null);
  rmSync(dir, { recursive: true, force: true });
});

/** A user and a cookie for them, without paying for a real password hash. */
async function signedIn(email = "noam@example.com") {
  const user = await User.create({ email, passwordHash: "unused" });
  return { user, cookie: `${SESSION_COOKIE}=${await signSession(user._id)}` };
}

function requestUpload(cookie: string, contentType = "image/jpeg") {
  return request(app).post("/api/assets/upload-url").set("Cookie", cookie).send({ contentType });
}

/** PUTs to the URL `upload-url` handed out, with no cookie, as a browser does to a presigned URL. */
function putBytes(uploadUrl: string, bytes = JPEG, contentType = "image/jpeg") {
  return request(app).put(new URL(uploadUrl).pathname).set("Content-Type", contentType).send(bytes);
}

function confirm(cookie: string, id: string) {
  return request(app).post(`/api/assets/${id}/confirm`).set("Cookie", cookie);
}

function deleteAsset(cookie: string, id: string) {
  return request(app).delete(`/api/assets/${id}`).set("Cookie", cookie);
}

/** A requested upload. The storage key is read from the row: the response doesn't carry it. */
async function requestedPhoto(cookie: string, contentType = "image/jpeg") {
  const { assetId, uploadUrl } = uploadUrlResponseSchema.parse(
    (await requestUpload(cookie, contentType)).body
  );
  const row = await Asset.findById(assetId).orFail();
  return { assetId, uploadUrl, storageKey: row.storageKey };
}

/** An asset that went through the whole dev flow: requested, uploaded, confirmed. */
async function uploadedPhoto(cookie: string) {
  const { assetId, uploadUrl, storageKey } = await requestedPhoto(cookie);
  await putBytes(uploadUrl);
  await confirm(cookie, assetId);
  return { assetId, storageKey };
}

async function characterUsing(userId: Types.ObjectId, assetId: string) {
  return CharacterRepo.create({
    userId,
    label: "Me",
    assetIds: [new Types.ObjectId(assetId)],
    consent: { ...characterConsent, acceptedAt: new Date() },
  });
}

describe("without a session", () => {
  const id = new Types.ObjectId().toHexString();

  it.each([
    ["POST", "/api/assets/upload-url"],
    ["POST", `/api/assets/${id}/confirm`],
    ["DELETE", `/api/assets/${id}`],
  ])("answers %s %s with 401 unauthorized", async (method, path) => {
    const res = await request(app)[method.toLowerCase() as "post" | "put" | "delete"](path);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe(errorCodeSchema.enum.unauthorized);
  });
});

describe("POST /api/assets/upload-url", () => {
  it("answers 201 with a URL back at the dev upload route and a pending row", async () => {
    const { user, cookie } = await signedIn();
    const res = await requestUpload(cookie, "image/png");
    expect(res.status).toBe(201);
    const body = uploadUrlResponseSchema.parse(res.body);
    expect(body.uploadUrl).toMatch(
      /^http:\/\/api\.test\/api\/assets\/upload\/[\w-]+\.[\w-]+\.[\w-]+$/
    );
    expect(res.body).not.toHaveProperty("storageKey");
    const row = await Asset.findById(body.assetId);
    expect(row?.userId.toHexString()).toBe(user._id.toHexString());
    expect(row?.storageKey).toBe(`uploads/${user._id.toHexString()}/${body.assetId}.png`);
    expect(row?.moderation).toBe(moderationStatusSchema.enum.pending);
  });

  it("answers with the bucket's own signed URL when storage is not local disk", async () => {
    setStorage(new BucketStorage());
    const { cookie } = await signedIn();
    const res = await requestUpload(cookie);
    expect(res.status).toBe(201);
    const body = uploadUrlResponseSchema.parse(res.body);
    const row = await Asset.findById(body.assetId).orFail();
    expect(body.uploadUrl).toBe(`https://bucket.test/put/${row.storageKey}`);
  });

  it("answers 400 validation_failed with a details line for an unsupported type", async () => {
    const { cookie } = await signedIn();
    const res = await requestUpload(cookie, "image/gif");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.validation_failed);
    expect(res.body.details).toEqual([expect.stringMatching(/^contentType: /)]);
    expect(await Asset.countDocuments()).toBe(0);
  });
});

describe("dev upload flow", () => {
  it("takes a photo from upload URL to bytes on disk to moderation ok", async () => {
    const { user, cookie } = await signedIn();
    const { assetId, uploadUrl, storageKey } = await requestedPhoto(cookie);

    const put = await putBytes(uploadUrl);
    expect(put.status).toBe(204);
    expect(readFileSync(storage.pathOf(storageKey))).toEqual(JPEG);

    const res = await confirm(cookie, assetId);
    expect(res.status).toBe(200);
    expect(assetSchema.parse(res.body)).toMatchObject({
      _id: assetId,
      userId: user._id.toHexString(),
      moderation: moderationStatusSchema.enum.ok,
      qualityPassed: null,
    });
  });
});

describe("PUT /api/assets/upload/:token", () => {
  it("is not mounted without ENABLE_DEV_UPLOAD, so the PUT hits requireAuth", async () => {
    delete process.env.ENABLE_DEV_UPLOAD;
    const prodApp = createApp();
    process.env.ENABLE_DEV_UPLOAD = "true";
    const { cookie } = await signedIn();
    const { uploadUrl, storageKey } = await requestedPhoto(cookie);
    const res = await request(prodApp)
      .put(new URL(uploadUrl).pathname)
      .set("Content-Type", "image/jpeg")
      .send(JPEG);
    expect(res.status).toBe(401);
    expect(await storage.exists(storageKey)).toBe(false);
  });

  it("answers 403 forbidden and writes nothing when storage is not local disk", async () => {
    const { cookie } = await signedIn();
    const { uploadUrl } = await requestedPhoto(cookie);
    const bucket = new BucketStorage();
    setStorage(bucket);
    const res = await putBytes(uploadUrl);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe(errorCodeSchema.enum.forbidden);
    expect(bucket.written).toEqual([]);
  });

  it("answers 400 validation_failed for a body that is not an image type", async () => {
    const { cookie } = await signedIn();
    const { uploadUrl, storageKey } = await requestedPhoto(cookie);
    const res = await putBytes(uploadUrl, Buffer.from("hello"), "text/plain");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.validation_failed);
    expect(res.body.details).toHaveLength(1);
    expect(await storage.exists(storageKey)).toBe(false);
  });

  it("answers 400 validation_failed for an empty body", async () => {
    const { cookie } = await signedIn();
    const { uploadUrl, storageKey } = await requestedPhoto(cookie);
    const res = await putBytes(uploadUrl, Buffer.alloc(0));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.validation_failed);
    expect(await storage.exists(storageKey)).toBe(false);
  });

  it("answers 403 forbidden for a content type other than the one requested", async () => {
    const { cookie } = await signedIn();
    const { uploadUrl, storageKey } = await requestedPhoto(cookie, "image/png");
    const res = await putBytes(uploadUrl, JPEG, "image/jpeg");
    expect(res.status).toBe(403);
    expect(res.body.code).toBe(errorCodeSchema.enum.forbidden);
    expect(await storage.exists(storageKey)).toBe(false);
  });

  it("answers 403 forbidden for a forged token", async () => {
    const res = await putBytes("http://api.test/api/assets/upload/not.a.token");
    expect(res.status).toBe(403);
    expect(res.body.code).toBe(errorCodeSchema.enum.forbidden);
  });

  it("refuses a session cookie's token as an upload token", async () => {
    const { cookie } = await signedIn();
    const sessionToken = cookie.split("=")[1];
    const res = await putBytes(`http://api.test/api/assets/upload/${sessionToken}`);
    expect(res.status).toBe(403);
  });
});

describe("POST /api/assets/:id/confirm", () => {
  it("answers 400 upload_missing before the bytes arrive and leaves the photo pending", async () => {
    const { cookie } = await signedIn();
    const { assetId } = uploadUrlResponseSchema.parse((await requestUpload(cookie)).body);
    const res = await confirm(cookie, assetId);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.upload_missing);
    expect((await Asset.findById(assetId))?.moderation).toBe(moderationStatusSchema.enum.pending);
  });

  it("answers the same 200 ok photo when confirmed twice", async () => {
    const { cookie } = await signedIn();
    const { assetId, uploadUrl } = await requestedPhoto(cookie);
    await putBytes(uploadUrl);
    const first = await confirm(cookie, assetId);
    const second = await confirm(cookie, assetId);
    expect(second.status).toBe(200);
    expect(assetSchema.parse(second.body)).toEqual(assetSchema.parse(first.body));
    expect(second.body.moderation).toBe(moderationStatusSchema.enum.ok);
  });

  it("answers 200 ok to both of two confirms that race", async () => {
    const { cookie } = await signedIn();
    const { assetId, uploadUrl } = await requestedPhoto(cookie);
    await putBytes(uploadUrl);
    const results = await Promise.all([confirm(cookie, assetId), confirm(cookie, assetId)]);
    for (const res of results) {
      expect(res.status).toBe(200);
      expect(assetSchema.parse(res.body).moderation).toBe(moderationStatusSchema.enum.ok);
    }
  });

  it("does not confirm a blocked photo back to ok", async () => {
    const { cookie } = await signedIn();
    const { assetId, uploadUrl } = await requestedPhoto(cookie);
    await putBytes(uploadUrl);
    await Asset.updateOne({ _id: assetId }, { moderation: moderationStatusSchema.enum.blocked });
    const res = await confirm(cookie, assetId);
    expect(res.status).toBe(200);
    expect(res.body.moderation).toBe(moderationStatusSchema.enum.blocked);
  });

  it("answers another user's asset with the same 404 as a missing one", async () => {
    const owner = await signedIn("owner@example.com");
    const other = await signedIn("other@example.com");
    const { assetId, uploadUrl } = await requestedPhoto(owner.cookie);
    await putBytes(uploadUrl);

    const theirs = await confirm(other.cookie, assetId);
    const missing = await confirm(other.cookie, new Types.ObjectId().toHexString());
    expect(theirs.status).toBe(404);
    expect(theirs.body.code).toBe(errorCodeSchema.enum.asset_not_found);
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe(theirs.body.code);
    expect((await Asset.findById(assetId))?.moderation).toBe(moderationStatusSchema.enum.pending);
  });

  it("answers 400 validation_failed with an id details line for a bad ObjectId", async () => {
    const { cookie } = await signedIn();
    const res = await confirm(cookie, "not-an-id");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.validation_failed);
    expect(res.body.details).toEqual([expect.stringMatching(/^id: /)]);
  });
});

describe("DELETE /api/assets/:id", () => {
  it("answers 204 and removes the file and the row", async () => {
    const { cookie } = await signedIn();
    const { assetId, storageKey } = await uploadedPhoto(cookie);
    const res = await deleteAsset(cookie, assetId);
    expect(res.status).toBe(204);
    expect(await storage.exists(storageKey)).toBe(false);
    expect(await Asset.findById(assetId)).toBeNull();
  });

  it("answers 409 asset_in_use while a live character lists the photo, and keeps it", async () => {
    const { user, cookie } = await signedIn();
    const { assetId, storageKey } = await uploadedPhoto(cookie);
    await characterUsing(user._id, assetId);
    const res = await deleteAsset(cookie, assetId);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe(errorCodeSchema.enum.asset_in_use);
    expect(await storage.exists(storageKey)).toBe(true);
    expect(await Asset.findById(assetId)).not.toBeNull();
  });

  it("answers 204 and removes the file when only a soft-deleted character lists it", async () => {
    const { user, cookie } = await signedIn();
    const { assetId, storageKey } = await uploadedPhoto(cookie);
    const character = await characterUsing(user._id, assetId);
    await CharacterRepo.deleteCharacter(character._id, user._id);
    const res = await deleteAsset(cookie, assetId);
    expect(res.status).toBe(204);
    expect(await storage.exists(storageKey)).toBe(false);
    expect(await Asset.findById(assetId)).toBeNull();
  });

  it("answers 404 asset_not_found on a second delete", async () => {
    const { cookie } = await signedIn();
    const { assetId } = await uploadedPhoto(cookie);
    await deleteAsset(cookie, assetId);
    const res = await deleteAsset(cookie, assetId);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe(errorCodeSchema.enum.asset_not_found);
  });

  it("answers another user's asset with the same 404 as a missing one, and keeps it", async () => {
    const owner = await signedIn("owner@example.com");
    const other = await signedIn("other@example.com");
    const { assetId, storageKey } = await uploadedPhoto(owner.cookie);

    const theirs = await deleteAsset(other.cookie, assetId);
    const missing = await deleteAsset(other.cookie, new Types.ObjectId().toHexString());
    expect(theirs.status).toBe(404);
    expect(theirs.body.code).toBe(errorCodeSchema.enum.asset_not_found);
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe(theirs.body.code);
    expect(await storage.exists(storageKey)).toBe(true);
    expect(await Asset.findById(assetId)).not.toBeNull();
  });

  it("answers 400 validation_failed with an id details line for a bad ObjectId", async () => {
    const { cookie } = await signedIn();
    const res = await deleteAsset(cookie, "not-an-id");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.validation_failed);
    expect(res.body.details).toEqual([expect.stringMatching(/^id: /)]);
  });
});
