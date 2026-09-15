import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Types } from "mongoose";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { Asset } from "../../src/assets/model.js";
import { Repo as AssetRepo } from "../../src/assets/repo.js";
import { Repo as CharacterRepo } from "../../src/characters/repo.js";
import { setQueuesForTest } from "../../src/config/queues.js";
import { DiskStorage } from "../../src/storage/disk.js";
import { setStorage } from "../../src/storage/index.js";
import { FakeProvider } from "../../src/video/fake.js";
import { setProvider } from "../../src/video/index.js";
import { useMongo } from "../setup/mongo.js";

process.env.SESSION_SECRET = "test-secret";
process.env.VIDEO_PROVIDER = "fake";

useMongo();

const app = createApp();
const PASSWORD = "correct horse battery";
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

let dir: string;
let storage: DiskStorage;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "creator-assets-"));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
  setStorage(null);
  setProvider(null);
  setQueuesForTest(null, null);
});

beforeEach(() => {
  rmSync(join(dir, "storage"), { recursive: true, force: true });
  storage = new DiskStorage(join(dir, "storage"));
  setStorage(storage);
  setProvider(new FakeProvider());
  setQueuesForTest({ add: async () => undefined }, { add: async () => undefined });
});

async function signUp(email: string): Promise<{ cookie: string; userId: string }> {
  const res = await request(app).post("/api/auth/register").send({ email, password: PASSWORD });
  if (res.status !== 201) throw new Error(`register failed: ${JSON.stringify(res.body)}`);
  const cookie = res.get("Set-Cookie")?.find((c) => c.startsWith("session="));
  if (cookie === undefined) throw new Error("no session cookie");
  return { cookie, userId: res.body._id as string };
}

async function requestUpload(cookie: string): Promise<{ assetId: string; storageKey: string }> {
  const res = await request(app)
    .post("/api/assets/upload-url")
    .set("Cookie", cookie)
    .send({ filename: "me.png", contentType: "image/png", kind: "face" });
  if (res.status !== 201) throw new Error(`upload-url failed: ${JSON.stringify(res.body)}`);
  return { assetId: res.body.assetId as string, storageKey: res.body.storageKey as string };
}

async function uploadBytes(cookie: string, assetId: string): Promise<void> {
  const res = await request(app)
    .put(`/api/assets/${assetId}/upload`)
    .set("Cookie", cookie)
    .set("content-type", "image/png")
    .send(PNG_BYTES);
  if (res.status !== 204) throw new Error(`upload failed: ${JSON.stringify(res.body)}`);
}

describe("auth", () => {
  it("answers 401 unauthorized on every route without a cookie", async () => {
    const id = new Types.ObjectId().toString();
    const responses = await Promise.all([
      request(app)
        .post("/api/assets/upload-url")
        .send({ filename: "me.png", contentType: "image/png", kind: "face" }),
      request(app).put(`/api/assets/${id}/upload`).set("content-type", "image/png").send(PNG_BYTES),
      request(app).post(`/api/assets/${id}/confirm`),
      request(app).delete(`/api/assets/${id}`),
    ]);
    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(res.body.code).toBe("unauthorized");
    }
  });
});

describe("POST /api/assets/upload-url", () => {
  it("creates a pending row and points the upload URL back at the dev PUT route", async () => {
    const { cookie, userId } = await signUp("a@example.com");
    const res = await request(app)
      .post("/api/assets/upload-url")
      .set("Cookie", cookie)
      .send({ filename: "me.png", contentType: "image/png", kind: "face" });
    expect(res.status).toBe(201);
    expect(res.body.assetId).toMatch(/^[0-9a-f]{24}$/);
    expect(new URL(res.body.uploadUrl as string).pathname).toBe(
      `/api/assets/${res.body.assetId}/upload`
    );
    expect(res.body.storageKey).toBe(`uploads/${userId}/${res.body.storageKey.split("/")[2]}`);
    expect(res.body.storageKey).toMatch(/\.png$/);
    expect(Date.parse(res.body.expiresAt as string)).toBeGreaterThan(Date.now());
    const asset = await AssetRepo.findById(res.body.assetId as string);
    expect(asset?.moderation).toBe("pending");
    expect(asset?.kind).toBe("face");
    expect(asset?.userId.toString()).toBe(userId);
  });

  it("answers 400 validation_failed for an unsupported content type", async () => {
    const { cookie } = await signUp("a@example.com");
    const res = await request(app)
      .post("/api/assets/upload-url")
      .set("Cookie", cookie)
      .send({ filename: "me.gif", contentType: "image/gif", kind: "face" });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("validation_failed");
    expect(res.body.details).toEqual([expect.stringMatching(/^contentType: /)]);
  });
});

describe("PUT /api/assets/:id/upload", () => {
  it("writes the raw bytes to storage under the asset's key and answers 204", async () => {
    const { cookie } = await signUp("a@example.com");
    const { assetId, storageKey } = await requestUpload(cookie);
    const res = await request(app)
      .put(`/api/assets/${assetId}/upload`)
      .set("Cookie", cookie)
      .set("content-type", "image/png")
      .send(PNG_BYTES);
    expect(res.status).toBe(204);
    expect(await storage.exists(storageKey)).toBe(true);
  });

  it("answers 400 validation_failed when the body is not an image", async () => {
    const { cookie } = await signUp("a@example.com");
    const { assetId, storageKey } = await requestUpload(cookie);
    const res = await request(app)
      .put(`/api/assets/${assetId}/upload`)
      .set("Cookie", cookie)
      .send({ not: "an image" });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("validation_failed");
    expect(await storage.exists(storageKey)).toBe(false);
  });

  it("answers 409 asset_already_confirmed on a second upload", async () => {
    const { cookie } = await signUp("a@example.com");
    const { assetId } = await requestUpload(cookie);
    await uploadBytes(cookie, assetId);
    await request(app).post(`/api/assets/${assetId}/confirm`).set("Cookie", cookie);
    const res = await request(app)
      .put(`/api/assets/${assetId}/upload`)
      .set("Cookie", cookie)
      .set("content-type", "image/png")
      .send(PNG_BYTES);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("asset_already_confirmed");
  });
});

describe("POST /api/assets/:id/confirm", () => {
  it("marks the photo ok once the file is in storage", async () => {
    const { cookie } = await signUp("a@example.com");
    const { assetId } = await requestUpload(cookie);
    await uploadBytes(cookie, assetId);
    const res = await request(app).post(`/api/assets/${assetId}/confirm`).set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body.moderation).toBe("ok");
    expect(res.body._id).toBe(assetId);
    expect((await AssetRepo.findById(assetId))?.moderation).toBe("ok");
  });

  it("answers 400 upload_missing when confirm comes before the bytes", async () => {
    const { cookie } = await signUp("a@example.com");
    const { assetId } = await requestUpload(cookie);
    const res = await request(app).post(`/api/assets/${assetId}/confirm`).set("Cookie", cookie);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("upload_missing");
    expect((await AssetRepo.findById(assetId))?.moderation).toBe("pending");
  });

  it("answers 404 asset_not_found for another user's photo", async () => {
    const owner = await signUp("owner@example.com");
    const stranger = await signUp("stranger@example.com");
    const { assetId } = await requestUpload(owner.cookie);
    await uploadBytes(owner.cookie, assetId);
    const res = await request(app)
      .post(`/api/assets/${assetId}/confirm`)
      .set("Cookie", stranger.cookie);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("asset_not_found");
  });
});

describe("DELETE /api/assets/:id", () => {
  it("removes the row and the file and answers 204", async () => {
    const { cookie } = await signUp("a@example.com");
    const { assetId, storageKey } = await requestUpload(cookie);
    await uploadBytes(cookie, assetId);
    const res = await request(app).delete(`/api/assets/${assetId}`).set("Cookie", cookie);
    expect(res.status).toBe(204);
    expect(await AssetRepo.findById(assetId)).toBeNull();
    expect(await storage.exists(storageKey)).toBe(false);
  });

  it("answers 409 asset_in_use while a character lists the photo", async () => {
    const { cookie, userId } = await signUp("a@example.com");
    const { assetId } = await requestUpload(cookie);
    await uploadBytes(cookie, assetId);
    await CharacterRepo.create({
      userId: new Types.ObjectId(userId),
      label: "Me",
      assetIds: [new Types.ObjectId(assetId)],
      photoCount: 1,
      sheetKeys: [],
      status: "pending",
      generation: 1,
      consent: { acceptedAt: new Date(), wording: "This is me." },
    });
    const res = await request(app).delete(`/api/assets/${assetId}`).set("Cookie", cookie);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("asset_in_use");
    expect(await Asset.countDocuments({ _id: assetId })).toBe(1);
  });

  it("answers 404 asset_not_found for another user's photo", async () => {
    const owner = await signUp("owner@example.com");
    const stranger = await signUp("stranger@example.com");
    const { assetId } = await requestUpload(owner.cookie);
    const res = await request(app).delete(`/api/assets/${assetId}`).set("Cookie", stranger.cookie);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("asset_not_found");
    expect(await AssetRepo.findById(assetId)).not.toBeNull();
  });

  it("answers 400 validation_failed for a malformed id", async () => {
    const { cookie } = await signUp("a@example.com");
    const res = await request(app).delete("/api/assets/not-an-id").set("Cookie", cookie);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("validation_failed");
    expect(res.body.details).toEqual([expect.stringMatching(/^id: /)]);
  });
});
