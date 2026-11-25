import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  characterConsent,
  characterListSchema,
  characterSchema,
  characterStatusSchema,
  errorCodeSchema,
  MAX_PHOTOS,
  type ModerationStatus,
  moderationStatusSchema,
} from "@creator/shared";
import { Types } from "mongoose";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { Repo as AssetRepo } from "../../src/assets/repo.js";
import { Character } from "../../src/characters/model.js";
import { Repo } from "../../src/characters/repo.js";
import { type FinalizeJob, type RendersJob, setQueuesForTest } from "../../src/config/queues.js";
import { sheetStorageKeys } from "../../src/media/sheetSplit.js";
import { RenderJob } from "../../src/renderJobs/model.js";
import { DiskStorage } from "../../src/storage/disk.js";
import { setStorage } from "../../src/storage/index.js";
import { User } from "../../src/users/model.js";
import { SESSION_COOKIE, signSession } from "../../src/utils/auth.js";
import { FakeProvider } from "../../src/video/fake.js";
import { setProvider } from "../../src/video/index.js";
import { useMongo } from "../setup/mongo.js";

/**
 * `/api/characters` through the whole app: a real session cookie, in-memory
 * Mongo, disk storage in a temp folder, the fake vendor, and the queues as
 * arrays. A sheet job is queued but never run, so no vendor is called.
 */
process.env.SESSION_SECRET = "test-secret-at-least-thirty-two-bytes";
process.env.PUBLIC_BASE_URL = "http://api.test";

useMongo();

const FILE_URL_BASE = "http://api.test/api/projects/files/";

const app = createApp();
const rendersQ: RendersJob[] = [];
const finalizeQ: FinalizeJob[] = [];
let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "creator-characters-router-"));
});

beforeEach(() => {
  rmSync(join(dir, "storage"), { recursive: true, force: true });
  setStorage(new DiskStorage(join(dir, "storage"), null, FILE_URL_BASE));
  setProvider(new FakeProvider());
  rendersQ.length = 0;
  finalizeQ.length = 0;
  setQueuesForTest({
    renders: { add: async (_n, payload) => rendersQ.push(payload) },
    finalize: { add: async (_n, payload) => finalizeQ.push(payload) },
    reExport: { add: async () => undefined },
  });
});

afterAll(() => {
  setProvider(null);
  setStorage(null);
  setQueuesForTest(null);
  rmSync(dir, { recursive: true, force: true });
});

/** A user and a cookie for them, without paying for a real password hash. */
async function signedIn(email = "noam@example.com") {
  const user = await User.create({ email, passwordHash: "unused", creditBalance: 100 });
  return { user, cookie: `${SESSION_COOKIE}=${await signSession(user._id)}` };
}

async function makePhotos(
  owner: Types.ObjectId,
  count = 3,
  moderation: ModerationStatus = moderationStatusSchema.enum.ok
): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const asset = await AssetRepo.create({ userId: owner, storageKey: `uploads/${owner}/p${i}` });
    await AssetRepo.setModeration(asset._id, moderation);
    ids.push(asset._id.toHexString());
  }
  return ids;
}

/** A character stored directly, with no sheet job behind it. */
async function makeCharacter(owner: Types.ObjectId, label = "Me") {
  return Repo.create({
    userId: owner,
    label,
    assetIds: (await makePhotos(owner)).map((id) => new Types.ObjectId(id)),
    consent: { ...characterConsent, acceptedAt: new Date() },
  });
}

async function makeReadyCharacter(owner: Types.ObjectId) {
  const character = await makeCharacter(owner);
  await Repo.setSheet(character._id, sheetStorageKeys(character._id.toString(), 1).panels, 1);
  return character;
}

function create(cookie: string, assetIds: string[], label = "Me") {
  return request(app)
    .post("/api/characters")
    .set("Cookie", cookie)
    .send({ label, assetIds, consentVersion: characterConsent.version });
}

function list(cookie: string, query = "") {
  return request(app).get(`/api/characters${query}`).set("Cookie", cookie);
}

function rename(cookie: string, id: string, label: string) {
  return request(app).patch(`/api/characters/${id}`).set("Cookie", cookie).send({ label });
}

function regenerate(cookie: string, id: string) {
  return request(app).post(`/api/characters/${id}/regenerate`).set("Cookie", cookie);
}

function deleteCharacter(cookie: string, id: string) {
  return request(app).delete(`/api/characters/${id}`).set("Cookie", cookie);
}

describe("without a session", () => {
  const id = new Types.ObjectId().toHexString();

  it.each([
    ["GET", "/api/characters"],
    ["POST", "/api/characters"],
    ["PATCH", `/api/characters/${id}`],
    ["POST", `/api/characters/${id}/regenerate`],
    ["DELETE", `/api/characters/${id}`],
  ])("answers %s %s with 401 unauthorized", async (method, path) => {
    const verb = method.toLowerCase() as "get" | "post" | "patch" | "delete";
    const res = await request(app)[verb](path);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe(errorCodeSchema.enum.unauthorized);
  });
});

describe("POST /api/characters", () => {
  it("answers 202 with a pending character, no sheetKeys, and queues its sheet", async () => {
    const { user, cookie } = await signedIn();
    const assetIds = await makePhotos(user._id);
    const res = await create(cookie, assetIds, "Grandpa");
    expect(res.status).toBe(202);
    expect(res.body).not.toHaveProperty("sheetKeys");
    expect(characterSchema.parse(res.body)).toMatchObject({
      userId: user._id.toHexString(),
      label: "Grandpa",
      assetIds,
      status: characterStatusSchema.enum.pending,
      generation: 1,
      deletedAt: null,
      consent: { version: characterConsent.version, wording: characterConsent.wording },
    });
    const job = await RenderJob.findOne({ characterId: new Types.ObjectId(res.body._id) });
    expect(rendersQ).toEqual([{ jobId: job?._id.toHexString() }]);
  });

  it("answers 400 validation_failed for more than MAX_PHOTOS photos", async () => {
    const { user, cookie } = await signedIn();
    const res = await create(cookie, await makePhotos(user._id, MAX_PHOTOS + 1));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.validation_failed);
    expect(res.body.details).toEqual([expect.stringMatching(/^assetIds: /)]);
    expect(await Character.countDocuments()).toBe(0);
  });

  it("answers 400 validation_failed with an assetIds details line for two photos", async () => {
    const { user, cookie } = await signedIn();
    const res = await create(cookie, await makePhotos(user._id, 2));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.validation_failed);
    expect(res.body.details).toEqual([expect.stringMatching(/^assetIds: /)]);
    expect(await Character.countDocuments()).toBe(0);
  });

  it("answers 400 not_enough_photos when the photos were never confirmed", async () => {
    const { user, cookie } = await signedIn();
    const assetIds = await makePhotos(user._id, 3, moderationStatusSchema.enum.pending);
    const res = await create(cookie, assetIds);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.not_enough_photos);
    expect(res.body.details).toEqual([expect.stringMatching(/^assetIds: /)]);
    expect(await Character.countDocuments()).toBe(0);
    expect(rendersQ).toEqual([]);
  });

  it("answers 404 asset_not_found for another user's photo", async () => {
    const { cookie } = await signedIn();
    const other = await signedIn("other@example.com");
    const res = await create(cookie, await makePhotos(other.user._id));
    expect(res.status).toBe(404);
    expect(res.body.code).toBe(errorCodeSchema.enum.asset_not_found);
    expect(await Character.countDocuments()).toBe(0);
  });
});

describe("GET /api/characters", () => {
  it("pages newest first over the caller's live characters only", async () => {
    const { user, cookie } = await signedIn();
    const other = await signedIn("other@example.com");
    const base = Date.now() - 60_000;
    const labels = ["one", "two", "three"];
    for (const [i, label] of labels.entries()) {
      const character = await makeCharacter(user._id, label);
      await Character.updateOne(
        { _id: character._id },
        { createdAt: new Date(base + i * 1000) },
        { timestamps: false }
      );
    }
    const gone = await makeCharacter(user._id, "deleted");
    await Repo.deleteCharacter(gone._id, user._id);
    await makeCharacter(other.user._id, "theirs");

    const first = await list(cookie, "?page=1&limit=2");
    const second = await list(cookie, "?page=2&limit=2");
    expect(first.status).toBe(200);
    expect(characterListSchema.parse(first.body).map((c) => c.label)).toEqual(["three", "two"]);
    expect(characterListSchema.parse(second.body).map((c) => c.label)).toEqual(["one"]);
    expect(first.body[0]).not.toHaveProperty("sheetKeys");
  });

  it("sends a ready character's face as a signed URL, and null before its first sheet", async () => {
    const { user, cookie } = await signedIn();
    await makeReadyCharacter(user._id);
    await makeCharacter(user._id, "Pending");
    const res = await list(cookie);
    const faces = new Map(characterListSchema.parse(res.body).map((c) => [c.label, c.faceUrl]));
    expect(faces.get("Me")?.startsWith(FILE_URL_BASE)).toBe(true);
    expect(faces.get("Pending")).toBeNull();
  });

  it("answers 400 validation_failed with a limit details line over the page cap", async () => {
    const { cookie } = await signedIn();
    const res = await list(cookie, "?limit=500");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.validation_failed);
    expect(res.body.details).toEqual([expect.stringMatching(/^limit: /)]);
  });
});

describe("PATCH /api/characters/:id", () => {
  it("answers 200 with the renamed character", async () => {
    const { user, cookie } = await signedIn();
    const character = await makeCharacter(user._id);
    const res = await rename(cookie, character._id.toHexString(), "Dad");
    expect(res.status).toBe(200);
    expect(characterSchema.parse(res.body).label).toBe("Dad");
    expect((await Character.findById(character._id))?.label).toBe("Dad");
  });

  it("answers 400 validation_failed with a label details line for an empty label", async () => {
    const { user, cookie } = await signedIn();
    const character = await makeCharacter(user._id);
    const res = await rename(cookie, character._id.toHexString(), "");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.validation_failed);
    expect(res.body.details).toEqual([expect.stringMatching(/^label: /)]);
  });

  it("answers another user's character with the same 404 as a missing one", async () => {
    const owner = await signedIn("owner@example.com");
    const other = await signedIn("other@example.com");
    const character = await makeCharacter(owner.user._id);

    const theirs = await rename(other.cookie, character._id.toHexString(), "Mine now");
    const missing = await rename(other.cookie, new Types.ObjectId().toHexString(), "Mine now");
    expect(theirs.status).toBe(404);
    expect(theirs.body.code).toBe(errorCodeSchema.enum.character_not_found);
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe(theirs.body.code);
    expect((await Character.findById(character._id))?.label).toBe("Me");
  });

  it("answers 400 validation_failed with an id details line for a bad ObjectId", async () => {
    const { cookie } = await signedIn();
    const res = await rename(cookie, "not-an-id", "Dad");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.validation_failed);
    expect(res.body.details).toEqual([expect.stringMatching(/^id: /)]);
  });
});

describe("POST /api/characters/:id/regenerate", () => {
  it("answers 202 with a ready character now pending, and queues a sheet", async () => {
    const { user, cookie } = await signedIn();
    const character = await makeReadyCharacter(user._id);
    const res = await regenerate(cookie, character._id.toHexString());
    expect(res.status).toBe(202);
    expect(res.body).not.toHaveProperty("sheetKeys");
    expect(characterSchema.parse(res.body).status).toBe(characterStatusSchema.enum.pending);
    expect(rendersQ).toHaveLength(1);
  });

  it("answers 409 sheet_in_progress while the first sheet is still pending", async () => {
    const { user, cookie } = await signedIn();
    const created = await create(cookie, await makePhotos(user._id));
    const res = await regenerate(cookie, created.body._id);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe(errorCodeSchema.enum.sheet_in_progress);
    expect(
      await RenderJob.countDocuments({ characterId: new Types.ObjectId(created.body._id) })
    ).toBe(1);
  });

  it("answers another user's character with the same 404 as a missing one", async () => {
    const owner = await signedIn("owner@example.com");
    const other = await signedIn("other@example.com");
    const character = await makeReadyCharacter(owner.user._id);

    const theirs = await regenerate(other.cookie, character._id.toHexString());
    const missing = await regenerate(other.cookie, new Types.ObjectId().toHexString());
    expect(theirs.status).toBe(404);
    expect(theirs.body.code).toBe(errorCodeSchema.enum.character_not_found);
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe(theirs.body.code);
    expect((await Character.findById(character._id))?.status).toBe(
      characterStatusSchema.enum.ready
    );
    expect(rendersQ).toEqual([]);
  });

  it("answers 400 validation_failed with an id details line for a bad ObjectId", async () => {
    const { cookie } = await signedIn();
    const res = await regenerate(cookie, "not-an-id");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.validation_failed);
    expect(res.body.details).toEqual([expect.stringMatching(/^id: /)]);
  });
});

describe("DELETE /api/characters/:id", () => {
  it("answers 204, then 404 character_not_found, and drops it from the list", async () => {
    const { user, cookie } = await signedIn();
    const character = await makeCharacter(user._id);
    const id = character._id.toHexString();

    const res = await deleteCharacter(cookie, id);
    expect(res.status).toBe(204);
    const again = await deleteCharacter(cookie, id);
    expect(again.status).toBe(404);
    expect(again.body.code).toBe(errorCodeSchema.enum.character_not_found);
    expect((await list(cookie)).body).toEqual([]);
    expect((await rename(cookie, id, "Back")).status).toBe(404);
  });

  it("answers another user's character with the same 404 as a missing one", async () => {
    const owner = await signedIn("owner@example.com");
    const other = await signedIn("other@example.com");
    const character = await makeCharacter(owner.user._id);

    const theirs = await deleteCharacter(other.cookie, character._id.toHexString());
    const missing = await deleteCharacter(other.cookie, new Types.ObjectId().toHexString());
    expect(theirs.status).toBe(404);
    expect(theirs.body.code).toBe(errorCodeSchema.enum.character_not_found);
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe(theirs.body.code);
    expect((await Character.findById(character._id))?.deletedAt).toBeNull();
  });

  it("answers 400 validation_failed with an id details line for a bad ObjectId", async () => {
    const { cookie } = await signedIn();
    const res = await deleteCharacter(cookie, "not-an-id");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.validation_failed);
    expect(res.body.details).toEqual([expect.stringMatching(/^id: /)]);
  });
});
