import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { characterConsent, overlayFontSchema, overlayPositionSchema } from "@creator/shared";
import { jest } from "@jest/globals";
import { Types } from "mongoose";
import { Repo as AssetRepo } from "../../src/assets/repo.js";
import { Repo as CharacterRepo } from "../../src/characters/repo.js";
import { type FinalizeJob, type RendersJob, setQueuesForTest } from "../../src/config/queues.js";
import { sheetStorageKeys } from "../../src/media/sheetSplit.js";
import { Manager } from "../../src/projects/manager.js";
import { Project } from "../../src/projects/model.js";
import { Repo } from "../../src/projects/repo.js";
import { RenderJob } from "../../src/renderJobs/model.js";
import { DiskStorage } from "../../src/storage/disk.js";
import { setStorage } from "../../src/storage/index.js";
import { Repo as TemplateRepo } from "../../src/templates/repo.js";
import { User } from "../../src/users/model.js";
import { FakeProvider } from "../../src/video/fake.js";
import { setProvider } from "../../src/video/index.js";
import { fund } from "../setup/credits.js";
import { useMongo } from "../setup/mongo.js";

/**
 * Project rules with in-memory Mongo, the fake vendor and array queues.
 * Characters are made ready by writing their sheet keys directly; no job
 * here is drained, so no FFmpeg fixtures are needed.
 */
useMongo();

const MINUTE = 60 * 1000;

let dir: string;
const rendersQ: RendersJob[] = [];
const finalizeQ: FinalizeJob[] = [];
const reExportQ: FinalizeJob[] = [];
const userId = new Types.ObjectId();
const otherUserId = new Types.ObjectId();

beforeEach(() => fund(userId));

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "creator-projects-"));
});

beforeEach(() => {
  rmSync(join(dir, "storage"), { recursive: true, force: true });
  setStorage(new DiskStorage(join(dir, "storage")));
  setProvider(new FakeProvider());
  rendersQ.length = 0;
  finalizeQ.length = 0;
  reExportQ.length = 0;
  setQueuesForTest({
    renders: { add: async (_n, payload) => rendersQ.push(payload) },
    finalize: { add: async (_n, payload) => finalizeQ.push(payload) },
    reExport: { add: async (_n, payload) => reExportQ.push(payload) },
  });
});

afterAll(() => {
  setProvider(null);
  setStorage(null);
  setQueuesForTest(null);
  rmSync(dir, { recursive: true, force: true });
});

async function makeTemplate() {
  return TemplateRepo.create({
    slug: "santa",
    title: "Santa",
    version: 1,
    occasions: ["christmas"],
    sourceVideoKey: "templates/santa/source.mp4",
    previewKey: "templates/santa/preview.mp4",
    posterKey: "templates/santa/poster.jpg",
    status: "live",
    costCredits: 10,
    durationSeconds: 3,
    resolution: "720p",
    aspectRatio: "9:16",
    seed: 42,
    audio: true,
    fieldSchema: [
      {
        key: "name",
        label: "Name",
        kind: "overlay",
        inputType: "text",
        maxLength: 40,
        required: true,
      },
    ],
    pipeline: [
      {
        type: "edit",
        promptTemplate:
          "{{face:0}} is the face; {{front:0}}, {{side:0}}, {{back:0}} the body. Edit Video 1: the man is replaced by {{face:0}}. Everything else as in Video 1.",
      },
      {
        type: "ffmpeg",
        overlayDefaults: {
          lineFields: ["name"],
          font: overlayFontSchema.enum.playfair,
          color: "#F5E6C8",
          position: overlayPositionSchema.enum["lower-third"],
          showAt: 1,
        },
      },
    ],
  });
}

async function balance(): Promise<number> {
  return (await User.findById(userId).orFail().exec()).creditBalance;
}

/** Ready without running a sheet job: the sheet keys are written directly. */
async function makeReadyCharacter(owner: Types.ObjectId = userId) {
  const assetIds: Types.ObjectId[] = [];
  for (let i = 0; i < 3; i += 1) {
    const asset = await AssetRepo.create({
      userId: owner,
      storageKey: `uploads/${owner}/p${i}.jpg`,
    });
    await AssetRepo.setModeration(asset._id, "ok");
    assetIds.push(asset._id);
  }
  const character = await CharacterRepo.create({
    userId: owner,
    label: "Me",
    assetIds,
    consent: { ...characterConsent, acceptedAt: new Date() },
  });
  await CharacterRepo.setSheet(
    character._id,
    sheetStorageKeys(character._id.toString(), 1).panels,
    1
  );
  return character;
}

async function makeProject(templateId: Types.ObjectId) {
  const character = await makeReadyCharacter();
  return Manager.create(userId, {
    templateId,
    characterIds: [character._id],
    fieldValues: { name: "Noam" },
  });
}

describe("create", () => {
  it("rejects another user's character with character_not_found", async () => {
    const template = await makeTemplate();
    const theirs = await makeReadyCharacter(otherUserId);
    await expect(
      Manager.create(userId, {
        templateId: template._id,
        characterIds: [theirs._id],
        fieldValues: { name: "Noam" },
      })
    ).rejects.toMatchObject({ code: "character_not_found" });
    expect(await Project.countDocuments()).toBe(0);
  });
});

describe("requestRender", () => {
  it("creates one job when two render requests race", async () => {
    const project = await makeProject((await makeTemplate())._id);
    const results = await Promise.allSettled([
      Manager.requestRender(project._id, userId),
      Manager.requestRender(project._id, userId),
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      code: "render_in_progress",
    });
    expect(await RenderJob.countDocuments({ projectId: project._id })).toBe(1);
    expect(rendersQ).toHaveLength(1);
    expect(await balance()).toBe(990);
  });

  it("refuses with insufficient_credits and leaves the project untouched", async () => {
    const project = await makeProject((await makeTemplate())._id);
    await fund(userId, 9);
    await expect(Manager.requestRender(project._id, userId)).rejects.toMatchObject({
      code: "insufficient_credits",
    });
    expect((await Repo.findById(project._id, userId)).status).toBe("draft");
    expect(await RenderJob.countDocuments({ projectId: project._id })).toBe(0);
    expect(await balance()).toBe(9);
  });
});

describe("failOrphans", () => {
  it("fails a stale rendering project with no job as stalled, and leaves a fresh one", async () => {
    const now = new Date();
    const template = await makeTemplate();
    const orphan = await makeProject(template._id);
    const fresh = await makeProject(template._id);
    await Project.updateOne(
      { _id: orphan._id },
      {
        status: "rendering",
        pending: { fieldValues: { name: "Noa" } },
        updatedAt: new Date(now.getTime() - 6 * MINUTE),
      },
      { timestamps: false }
    );
    await Project.updateOne({ _id: fresh._id }, { status: "rendering" });

    expect(await Manager.failOrphans(now)).toBe(1);
    const failed = await Project.findById(orphan._id);
    expect(failed?.status).toBe("failed");
    expect(failed?.failureCode).toBe("stalled");
    expect(failed?.pending).toBeNull();
    expect(failed?.fieldValues.get("name")).toBe("Noam");
    const untouched = await Project.findById(fresh._id);
    expect(untouched?.status).toBe("rendering");
    expect(untouched?.failureCode).toBeNull();
  });
});

describe("share slug", () => {
  const slugClash = Object.assign(new Error("E11000 duplicate key"), {
    code: 11000,
    keyPattern: { shareSlug: 1 },
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("retries with a new suffix when the slug collides", async () => {
    const template = await makeTemplate();
    const real = Repo.create.bind(Repo);
    const create = jest
      .spyOn(Repo, "create")
      .mockRejectedValueOnce(slugClash)
      .mockImplementation(real);

    const project = await makeProject(template._id);

    expect(create).toHaveBeenCalledTimes(2);
    const slugs = create.mock.calls.map(([fields]) => fields.shareSlug);
    expect(slugs[0]).not.toBe(slugs[1]);
    expect(project.shareSlug).toBe(slugs[1]);
  });

  it("gives up after three collisions", async () => {
    const template = await makeTemplate();
    const create = jest.spyOn(Repo, "create").mockRejectedValue(slugClash);

    await expect(makeProject(template._id)).rejects.toBe(slugClash);
    expect(create).toHaveBeenCalledTimes(3);
  });

  it("does not retry a duplicate on any other field", async () => {
    const template = await makeTemplate();
    const otherClash = Object.assign(new Error("E11000 duplicate key"), {
      code: 11000,
      keyPattern: { userId: 1 },
    });
    const create = jest.spyOn(Repo, "create").mockRejectedValue(otherClash);

    await expect(makeProject(template._id)).rejects.toBe(otherClash);
    expect(create).toHaveBeenCalledTimes(1);
  });
});

describe("updateOverlay", () => {
  const look = {
    font: overlayFontSchema.enum.playfair,
    color: "#FFFFFF",
    position: overlayPositionSchema.enum.centre,
    showAt: 2,
  } as const;

  /** A project as a finished render leaves it: a completed job and a master key, no files. */
  async function makeRenderedProject() {
    const project = await makeProject((await makeTemplate())._id);
    const job = await Manager.requestRender(project._id, userId);
    await RenderJob.updateOne({ _id: job._id }, { status: "completed" });
    await Repo.setOutputs(
      project._id,
      job._id,
      {
        masterKey: `projects/${project._id}/${job._id}/master.mp4`,
        exportKey: `projects/${project._id}/${job._id}/export.mp4`,
      },
      { fieldValues: project.fieldValues, overlayConfig: project.overlayConfig ?? null }
    );
    await Repo.setStatus(project._id, "complete");
    return project;
  }

  it("creates one re-export job when two overlay edits race", async () => {
    const project = await makeRenderedProject();
    const results = await Promise.allSettled([
      Manager.updateOverlay(project._id, userId, { overlayConfig: look }),
      Manager.updateOverlay(project._id, userId, { overlayConfig: look }),
    ]);
    const rejected = results.filter((r) => r.status === "rejected");
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      code: "render_in_progress",
    });
    expect(await RenderJob.countDocuments({ projectId: project._id })).toBe(2);
    expect(reExportQ).toHaveLength(1);
    expect(await balance()).toBe(990);
  });

  it("lets only one of an overlay edit and a paid render claim the project", async () => {
    const project = await makeRenderedProject();
    const results = await Promise.allSettled([
      Manager.updateOverlay(project._id, userId, { overlayConfig: look }),
      Manager.requestRender(project._id, userId),
    ]);
    const rejected = results.filter((r) => r.status === "rejected");
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      code: "render_in_progress",
    });
    expect(await RenderJob.countDocuments({ projectId: project._id })).toBe(2);
    expect(await balance()).toBe(results[1].status === "fulfilled" ? 980 : 990);
  });
});
