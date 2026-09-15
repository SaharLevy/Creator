import { Types } from "mongoose";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { Repo as AssetRepo } from "../../src/assets/repo.js";
import type { ModerationStatus } from "../../src/assets/types.js";
import { Character } from "../../src/characters/model.js";
import { type RendersJob, setQueuesForTest } from "../../src/config/queues.js";
import { Repo as JobRepo } from "../../src/renderJobs/repo.js";
import { FakeProvider } from "../../src/video/fake.js";
import { setProvider } from "../../src/video/index.js";
import { useMongo } from "../setup/mongo.js";

process.env.SESSION_SECRET = "test-secret";
process.env.VIDEO_PROVIDER = "fake";

useMongo();

const app = createApp();
const PASSWORD = "correct horse battery";
const rendersQ: RendersJob[] = [];

beforeEach(() => {
  setProvider(new FakeProvider());
  rendersQ.length = 0;
  setQueuesForTest({ add: async (_n, d) => rendersQ.push(d) }, { add: async () => undefined });
});

afterAll(() => {
  setProvider(null);
  setQueuesForTest(null, null);
});

async function signUp(email: string): Promise<{ cookie: string; userId: string }> {
  const res = await request(app).post("/api/auth/register").send({ email, password: PASSWORD });
  if (res.status !== 201) throw new Error(`register failed: ${JSON.stringify(res.body)}`);
  const cookie = res.get("Set-Cookie")?.find((c) => c.startsWith("session="));
  if (cookie === undefined) throw new Error("no session cookie");
  return { cookie, userId: res.body._id as string };
}

async function makeAssets(userId: string, moderations: ModerationStatus[]): Promise<string[]> {
  const ids: string[] = [];
  for (const [i, moderation] of moderations.entries()) {
    const asset = await AssetRepo.create({
      userId: new Types.ObjectId(userId),
      storageKey: `uploads/${userId}/p${i}.jpg`,
      kind: "face",
      angle: null,
      qualityChecks: null,
      moderation,
    });
    ids.push(asset._id.toString());
  }
  return ids;
}

async function createCharacter(
  cookie: string,
  assetIds: string[],
  label = "Me"
): Promise<request.Response> {
  return request(app)
    .post("/api/characters")
    .set("Cookie", cookie)
    .send({ label, assetIds, consentWording: "This is me." });
}

describe("POST /api/characters", () => {
  it("answers 202 pending, queues the sheet job, and keeps sheetKeys out of the body", async () => {
    const { cookie, userId } = await signUp("a@example.com");
    const assetIds = await makeAssets(userId, ["ok", "ok", "ok"]);
    const res = await createCharacter(cookie, assetIds);
    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({
      label: "Me",
      userId,
      status: "pending",
      photoCount: 3,
      generation: 1,
      deletedAt: null,
      consent: { wording: "This is me." },
    });
    expect(res.body.assetIds).toEqual(assetIds);
    expect(res.body).not.toHaveProperty("sheetKeys");
    expect(rendersQ).toHaveLength(1);
    const job = await JobRepo.findById(rendersQ[0]?.jobId as string);
    expect(job?.kind).toBe("sheet");
    expect(job?.characterId?.toString()).toBe(res.body._id);
    expect(job?.inputs.photoKeys).toHaveLength(3);
  });

  it("answers 400 not_enough_photos when fewer than three photos passed checks", async () => {
    const { cookie, userId } = await signUp("a@example.com");
    const assetIds = await makeAssets(userId, ["ok", "ok", "pending"]);
    const res = await createCharacter(cookie, assetIds);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("not_enough_photos");
    expect(rendersQ).toHaveLength(0);
    expect(await Character.countDocuments({})).toBe(0);
  });

  it("answers 400 validation_failed when only two ids are sent at all", async () => {
    const { cookie, userId } = await signUp("a@example.com");
    const assetIds = await makeAssets(userId, ["ok", "ok"]);
    const res = await createCharacter(cookie, assetIds);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("validation_failed");
    expect(res.body.details).toEqual([expect.stringMatching(/^assetIds: /)]);
  });

  it("answers 404 asset_not_found when one of the photos belongs to someone else", async () => {
    const owner = await signUp("owner@example.com");
    const stranger = await signUp("stranger@example.com");
    const mine = await makeAssets(owner.userId, ["ok", "ok"]);
    const theirs = await makeAssets(stranger.userId, ["ok"]);
    const res = await createCharacter(owner.cookie, [...mine, ...theirs]);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("asset_not_found");
  });

  it("answers 401 unauthorized without a cookie", async () => {
    const res = await request(app)
      .post("/api/characters")
      .send({ label: "Me", assetIds: [], consentWording: "x" });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("unauthorized");
  });
});

describe("GET /api/characters", () => {
  it("lists only the signed-in user's characters", async () => {
    const me = await signUp("me@example.com");
    const other = await signUp("other@example.com");
    await createCharacter(me.cookie, await makeAssets(me.userId, ["ok", "ok", "ok"]), "Mine");
    await createCharacter(
      other.cookie,
      await makeAssets(other.userId, ["ok", "ok", "ok"]),
      "Theirs"
    );
    const res = await request(app).get("/api/characters").set("Cookie", me.cookie);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].label).toBe("Mine");
    expect(res.body[0]).not.toHaveProperty("sheetKeys");
  });
});

describe("PATCH /api/characters/:id", () => {
  it("renames the character", async () => {
    const { cookie, userId } = await signUp("a@example.com");
    const created = await createCharacter(cookie, await makeAssets(userId, ["ok", "ok", "ok"]));
    const res = await request(app)
      .patch(`/api/characters/${created.body._id}`)
      .set("Cookie", cookie)
      .send({ label: "Dad" });
    expect(res.status).toBe(200);
    expect(res.body.label).toBe("Dad");
    expect((await Character.findById(created.body._id))?.label).toBe("Dad");
  });

  it("answers 400 validation_failed for an empty label", async () => {
    const { cookie, userId } = await signUp("a@example.com");
    const created = await createCharacter(cookie, await makeAssets(userId, ["ok", "ok", "ok"]));
    const res = await request(app)
      .patch(`/api/characters/${created.body._id}`)
      .set("Cookie", cookie)
      .send({ label: "" });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("validation_failed");
    expect(res.body.details).toEqual([expect.stringMatching(/^label: /)]);
  });

  it("answers 404 character_not_found for another user's character", async () => {
    const owner = await signUp("owner@example.com");
    const stranger = await signUp("stranger@example.com");
    const created = await createCharacter(
      owner.cookie,
      await makeAssets(owner.userId, ["ok", "ok", "ok"])
    );
    const res = await request(app)
      .patch(`/api/characters/${created.body._id}`)
      .set("Cookie", stranger.cookie)
      .send({ label: "Hijacked" });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("character_not_found");
  });
});

describe("POST /api/characters/:id/regenerate", () => {
  it("answers 409 sheet_in_progress while the first sheet is still pending", async () => {
    const { cookie, userId } = await signUp("a@example.com");
    const created = await createCharacter(cookie, await makeAssets(userId, ["ok", "ok", "ok"]));
    const res = await request(app)
      .post(`/api/characters/${created.body._id}/regenerate`)
      .set("Cookie", cookie);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("sheet_in_progress");
    expect(rendersQ).toHaveLength(1);
  });
});

describe("DELETE /api/characters/:id", () => {
  it("soft-deletes: answers 204, the list no longer shows it, the row stays", async () => {
    const { cookie, userId } = await signUp("a@example.com");
    const created = await createCharacter(cookie, await makeAssets(userId, ["ok", "ok", "ok"]));
    const res = await request(app)
      .delete(`/api/characters/${created.body._id}`)
      .set("Cookie", cookie);
    expect(res.status).toBe(204);
    const list = await request(app).get("/api/characters").set("Cookie", cookie);
    expect(list.body).toEqual([]);
    const row = await Character.findById(created.body._id).exec();
    expect(row).not.toBeNull();
    expect(row?.deletedAt).toBeInstanceOf(Date);
    const again = await request(app)
      .delete(`/api/characters/${created.body._id}`)
      .set("Cookie", cookie);
    expect(again.status).toBe(404);
    expect(again.body.code).toBe("character_not_found");
  });
});
