import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { characterConsent, characterStatusSchema, moderationStatusSchema } from "@creator/shared";
import { Types } from "mongoose";
import { Asset } from "../../src/assets/model.js";
import { Repo as AssetRepo } from "../../src/assets/repo.js";
import { Manager } from "../../src/characters/manager.js";
import { Character } from "../../src/characters/model.js";
import { Repo } from "../../src/characters/repo.js";
import { type FinalizeJob, type RendersJob, setQueuesForTest } from "../../src/config/queues.js";
import { LedgerEntry } from "../../src/creditLedger/model.js";
import { sheetStorageKeys } from "../../src/media/sheetSplit.js";
import { RenderJob } from "../../src/renderJobs/model.js";
import { Repo as JobRepo } from "../../src/renderJobs/repo.js";
import { DiskStorage } from "../../src/storage/disk.js";
import { setStorage } from "../../src/storage/index.js";
import { User } from "../../src/users/model.js";
import { FakeProvider } from "../../src/video/fake.js";
import { setProvider } from "../../src/video/index.js";
import { fund } from "../setup/credits.js";
import { useMongo } from "../setup/mongo.js";

/**
 * Character rules with the repo on in-memory Mongo, storage in a temp
 * folder, the fake vendor, and the queues as arrays. Nothing here runs a
 * sheet job to completion, so no FFmpeg fixtures are needed.
 */
useMongo();

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

let dir: string;
let storage: DiskStorage;
const rendersQ: RendersJob[] = [];
const finalizeQ: FinalizeJob[] = [];
const userId = new Types.ObjectId();

beforeEach(() => fund(userId));
const otherUserId = new Types.ObjectId();

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "creator-characters-"));
});

beforeEach(() => {
  rmSync(join(dir, "storage"), { recursive: true, force: true });
  storage = new DiskStorage(join(dir, "storage"));
  setStorage(storage);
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

async function makePhotos(owner: Types.ObjectId, count = 3, name = "p"): Promise<Types.ObjectId[]> {
  const ids: Types.ObjectId[] = [];
  for (let i = 0; i < count; i += 1) {
    const asset = await AssetRepo.create({
      userId: owner,
      storageKey: `uploads/${owner}/${name}${i}.jpg`,
    });
    await AssetRepo.setModeration(asset._id, "ok");
    ids.push(asset._id);
  }
  return ids;
}

/** A character stored directly, with no sheet job behind it. */
async function makeCharacter(owner: Types.ObjectId = userId) {
  return Repo.create({
    userId: owner,
    label: "Me",
    assetIds: await makePhotos(owner),
    consent: { ...characterConsent, acceptedAt: new Date() },
  });
}

async function makeReadyCharacter() {
  const character = await makeCharacter();
  const keys = sheetStorageKeys(character._id.toString(), 1);
  await Repo.setSheet(character._id, keys.panels, 1);
  return character;
}

describe("create", () => {
  it("refuses with insufficient_credits and leaves no character behind", async () => {
    await fund(userId, 0);
    const assetIds = await makePhotos(userId);
    await expect(
      Manager.create(userId, { label: "Me", assetIds, consentVersion: characterConsent.version })
    ).rejects.toMatchObject({ code: "insufficient_credits" });
    expect(await Character.countDocuments()).toBe(0);
  });

  it("rejects an outdated consent version with consent_outdated", async () => {
    const assetIds = await makePhotos(userId);
    await expect(
      Manager.create(userId, { label: "Me", assetIds, consentVersion: "character-consent-v0" })
    ).rejects.toMatchObject({ code: "consent_outdated" });
    expect(await Character.countDocuments()).toBe(0);
  });

  it("stores the server's own consent wording, not the request's", async () => {
    const assetIds = await makePhotos(userId);
    const request = {
      label: "Me",
      assetIds,
      consentVersion: characterConsent.version,
      wording: "I agree to nothing",
    };
    const { character } = await Manager.create(userId, request);
    const stored = await Repo.findById(character._id, userId);
    expect(stored.consent.version).toBe(characterConsent.version);
    expect(stored.consent.wording).toBe(characterConsent.wording);
    expect(stored.consent.acceptedAt).toBeInstanceOf(Date);
  });

  it("accepts an asset id repeated twice and keeps it once", async () => {
    const [a, b, c] = await makePhotos(userId);
    const assetIds = [a, a, b, c] as Types.ObjectId[];
    const { character } = await Manager.create(userId, {
      label: "Me",
      assetIds,
      consentVersion: characterConsent.version,
    });
    expect(character.assetIds).toHaveLength(3);
  });

  it("sends only photos with moderation ok and quality not failed to the sheet", async () => {
    const good = await makePhotos(userId);
    const [blocked, badQuality] = await makePhotos(userId, 2, "x");
    await AssetRepo.setModeration(blocked, moderationStatusSchema.enum.blocked);
    await Asset.updateOne({ _id: badQuality }, { qualityPassed: false });
    const { character } = await Manager.create(userId, {
      label: "Me",
      assetIds: [...good, blocked, badQuality] as Types.ObjectId[],
      consentVersion: characterConsent.version,
    });
    expect(character.assetIds).toEqual(good);
  });

  it("rejects another user's photo with asset_not_found", async () => {
    const [a, b] = await makePhotos(userId, 2);
    const [theirs] = await makePhotos(otherUserId, 1);
    await expect(
      Manager.create(userId, {
        label: "Me",
        assetIds: [a, b, theirs] as Types.ObjectId[],
        consentVersion: characterConsent.version,
      })
    ).rejects.toMatchObject({ code: "asset_not_found" });
    expect(await Character.countDocuments()).toBe(0);
  });
});

describe("findById", () => {
  it("answers another user's character the same as a missing one", async () => {
    const character = await makeCharacter();
    await expect(Manager.findById(character._id, otherUserId)).rejects.toMatchObject({
      code: "character_not_found",
    });
    await expect(Manager.findById(new Types.ObjectId(), userId)).rejects.toMatchObject({
      code: "character_not_found",
    });
  });
});

describe("deleteCharacter", () => {
  it("refuses another user and leaves the character untouched", async () => {
    const character = await makeCharacter();
    await expect(Manager.deleteCharacter(character._id, otherUserId)).rejects.toMatchObject({
      code: "character_not_found",
    });
    const stored = await Character.findById(character._id);
    expect(stored?.deletedAt).toBeNull();
  });

  it("does not overwrite the first deletedAt on a second delete", async () => {
    const character = await makeCharacter();
    await Manager.deleteCharacter(character._id, userId);
    const first = (await Character.findById(character._id))?.deletedAt;
    expect(first).toBeInstanceOf(Date);
    await expect(Manager.deleteCharacter(character._id, userId)).rejects.toMatchObject({
      code: "character_not_found",
    });
    const after = (await Character.findById(character._id))?.deletedAt;
    expect(after?.getTime()).toBe(first?.getTime());
  });
});

describe("regenerateSheet", () => {
  it("starts one sheet job when two regenerates race", async () => {
    const character = await makeReadyCharacter();
    const results = await Promise.allSettled([
      Manager.regenerateSheet(character._id, userId),
      Manager.regenerateSheet(character._id, userId),
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      code: "sheet_in_progress",
    });
    expect(await RenderJob.countDocuments({ characterId: character._id })).toBe(1);
    expect((await User.findById(userId).orFail().exec()).creditBalance).toBe(999);
  });

  it("keeps only the winner's new photos when two regenerates with new photos race", async () => {
    const character = await makeCharacter();
    await Repo.setStatus(character._id, characterStatusSchema.enum.rejected);
    const photoSets = [await makePhotos(userId, 3, "a"), await makePhotos(userId, 3, "b")];
    const results = await Promise.allSettled(
      photoSets.map((assetIds) =>
        Manager.regenerateSheet(character._id, userId, {
          assetIds,
          consentVersion: characterConsent.version,
        })
      )
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const winner = photoSets.find((_, i) => results[i]?.status === "fulfilled");
    const stored = await Repo.findById(character._id, userId);
    expect(stored.assetIds.map(String).sort()).toEqual(winner?.map(String).sort());
  });

  it("swaps a rejected character's photos for the usable new ones, with fresh consent", async () => {
    const character = await makeCharacter();
    await Character.updateOne(
      { _id: character._id },
      { status: characterStatusSchema.enum.rejected, "consent.acceptedAt": new Date(0) }
    );
    const fresh = await makePhotos(userId, 3, "new");
    const unmoderated = await AssetRepo.create({ userId, storageKey: "uploads/unmoderated.jpg" });
    const { job } = await Manager.regenerateSheet(character._id, userId, {
      assetIds: [...fresh, unmoderated._id],
      consentVersion: characterConsent.version,
    });
    const stored = await Repo.findById(character._id, userId);
    expect(stored.assetIds.map(String).sort()).toEqual(fresh.map(String).sort());
    expect(stored.consent.acceptedAt.getTime()).toBeGreaterThan(0);
    expect([...job.photoKeys].sort()).toEqual(
      [0, 1, 2].map((i) => `uploads/${userId}/new${i}.jpg`)
    );
  });

  it("refuses new photos under an outdated consent before charging anything", async () => {
    const character = await makeReadyCharacter();
    const assetIds = await makePhotos(userId, 3, "new");
    await expect(
      Manager.regenerateSheet(character._id, userId, { assetIds, consentVersion: "v0" })
    ).rejects.toMatchObject({ code: "consent_outdated" });
    expect((await User.findById(userId).orFail().exec()).creditBalance).toBe(1000);
    expect(await LedgerEntry.countDocuments()).toBe(0);
  });

  it("loses the claim when the photos changed after they were read", async () => {
    const character = await makeCharacter();
    await Repo.setStatus(character._id, characterStatusSchema.enum.failed);
    const stale = [new Types.ObjectId(), ...character.assetIds.slice(1)];
    expect(await Repo.claimForSheet(character._id, userId, stale)).toBeNull();
    expect(await Repo.claimForSheet(character._id, userId, character.assetIds)).not.toBeNull();
  });

  it("refuses new photos for a character that already has a sheet, charging nothing", async () => {
    const character = await makeReadyCharacter();
    const assetIds = await makePhotos(userId, 3, "new");
    await expect(
      Manager.regenerateSheet(character._id, userId, {
        assetIds,
        consentVersion: characterConsent.version,
      })
    ).rejects.toMatchObject({ code: "character_has_sheet" });
    expect(await LedgerEntry.countDocuments()).toBe(0);
    expect((await Repo.findById(character._id, userId)).assetIds).toEqual(character.assetIds);
  });
});

describe("failOrphans", () => {
  it("fails a stale pending character with no sheet job, and only that one", async () => {
    const now = new Date();
    const stale = new Date(now.getTime() - 6 * MINUTE);
    const orphan = await makeCharacter();
    const fresh = await makeCharacter();
    const working = await makeCharacter();
    await JobRepo.createSheetJob({
      characterId: working._id,
      userId,
      provider: "fake",
      photoKeys: ["photos/1.jpg"],
      newGeneration: 1,
    });
    for (const id of [orphan._id, working._id]) {
      await Character.updateOne({ _id: id }, { updatedAt: stale }, { timestamps: false });
    }

    expect(await Manager.failOrphans(now)).toBe(1);
    expect((await Character.findById(orphan._id))?.status).toBe("failed");
    expect((await Character.findById(fresh._id))?.status).toBe("pending");
    expect((await Character.findById(working._id))?.status).toBe("pending");
  });
});

describe("purgeDeleted", () => {
  async function putSheets(characterId: Types.ObjectId, generations: number): Promise<string[]> {
    const keys: string[] = [];
    for (let g = 1; g <= generations; g += 1) {
      const { sheet, panels } = sheetStorageKeys(characterId.toString(), g);
      keys.push(sheet, ...panels);
    }
    for (const key of keys) await storage.putBytes(key, Buffer.from("png"), "image/png");
    return keys;
  }

  it("removes every sheet generation and the document 30 days after a delete", async () => {
    const now = new Date();
    const expired = await makeCharacter();
    const recent = await makeCharacter();
    await Character.updateOne(
      { _id: expired._id },
      { generation: 2, deletedAt: new Date(now.getTime() - 31 * DAY) }
    );
    await Character.updateOne(
      { _id: recent._id },
      { generation: 2, deletedAt: new Date(now.getTime() - 29 * DAY) }
    );
    const expiredKeys = await putSheets(expired._id, 2);
    const recentKeys = await putSheets(recent._id, 2);
    expect(expiredKeys).toHaveLength(10);

    expect(await Manager.purgeDeleted(now)).toBe(1);
    for (const key of expiredKeys) expect(await storage.exists(key)).toBe(false);
    expect(await Character.findById(expired._id)).toBeNull();
    for (const key of recentKeys) expect(await storage.exists(key)).toBe(true);
    expect(await Character.findById(recent._id)).not.toBeNull();
  });
});
