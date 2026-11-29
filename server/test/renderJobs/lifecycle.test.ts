import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { characterConsent, overlayFontSchema, overlayPositionSchema } from "@creator/shared";
import { jest } from "@jest/globals";
import { Types } from "mongoose";
import { Repo as AssetRepo } from "../../src/assets/repo.js";
import { Manager as CharacterManager } from "../../src/characters/manager.js";
import { Repo as CharacterRepo } from "../../src/characters/repo.js";
import { type FinalizeJob, type RendersJob, setQueuesForTest } from "../../src/config/queues.js";
import { probeDuration } from "../../src/media/probe.js";
import { sheetStorageKeys } from "../../src/media/sheetSplit.js";
import { Manager as ProjectManager } from "../../src/projects/manager.js";
import { Project } from "../../src/projects/model.js";
import { Repo as ProjectRepo } from "../../src/projects/repo.js";
import { Manager, overlaySpec } from "../../src/renderJobs/manager.js";
import { Repo as JobRepo } from "../../src/renderJobs/repo.js";
import { RenderStep } from "../../src/renderSteps/model.js";
import { Repo as StepRepo } from "../../src/renderSteps/repo.js";
import { DiskStorage } from "../../src/storage/disk.js";
import { setStorage } from "../../src/storage/index.js";
import { Repo as TemplateRepo } from "../../src/templates/repo.js";
import { User } from "../../src/users/model.js";
import { FakeProvider } from "../../src/video/fake.js";
import { setProvider } from "../../src/video/index.js";
import { fund } from "../setup/credits.js";
import { useMongo } from "../setup/mongo.js";

/**
 * The whole loop with nothing external: the fake vendor hands back local
 * fixtures, storage is a temp folder, the two queues are arrays drained by
 * hand, Mongo is in memory, and FFmpeg is real on 180x320 clips.
 */
useMongo();

let dir: string;
let storage: DiskStorage;
let fake: FakeProvider;
const rendersQ: RendersJob[] = [];
const finalizeQ: FinalizeJob[] = [];
const userId = new Types.ObjectId();

beforeEach(() => fund(userId));

async function balance(): Promise<number> {
  return (await User.findById(userId).orFail().exec()).creditBalance;
}

function clip(path: string, seconds: number): void {
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    `color=c=gray:s=180x320:d=${seconds}:r=30`,
    "-f",
    "lavfi",
    "-i",
    `sine=frequency=440:duration=${seconds}`,
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    path,
  ]);
}

/**
 * Runs whatever is queued until both queues are empty â€” a synchronous
 * stand-in for the two workers. After a submit, the vendor's webhook is
 * played back for the step, which is what fal would do a minute later.
 */
async function drain(): Promise<void> {
  while (rendersQ.length > 0 || finalizeQ.length > 0) {
    const r = rendersQ.shift();
    if (r !== undefined) {
      const jobId = new Types.ObjectId(r.jobId);
      await Manager.runNextStep(jobId);
      for (const step of await StepRepo.listByJob(jobId)) {
        if (step.status === "submitted" && step.vendorRequestId != null) {
          await Manager.onWebhook({ providerJobId: step.vendorRequestId });
        }
      }
    }
    const f = finalizeQ.shift();
    if (f !== undefined) await Manager.collectStep(new Types.ObjectId(f.stepId));
  }
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "creator-lifecycle-"));
  clip(join(dir, "source.mp4"), 3);
  clip(join(dir, "output-ok.mp4"), 3.02);
  clip(join(dir, "output-long.mp4"), 5);
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "color=c=white:s=400x200",
    "-frames:v",
    "1",
    join(dir, "sheet.png"),
  ]);
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "color=c=blue:s=64x64",
    "-frames:v",
    "1",
    join(dir, "photo.jpg"),
  ]);
  writeFileSync(join(dir, "broken.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x13, 0x37]));
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "color=c=white:s=3x200",
    "-frames:v",
    "1",
    join(dir, "sliver.png"),
  ]);
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(async () => {
  rmSync(join(dir, "storage"), { recursive: true, force: true });
  storage = new DiskStorage(join(dir, "storage"));
  setStorage(storage);
  fake = new FakeProvider();
  fake.outputUrl = pathToFileURL(join(dir, "output-ok.mp4")).href;
  fake.sheetUrl = pathToFileURL(join(dir, "sheet.png")).href;
  setProvider(fake);
  rendersQ.length = 0;
  finalizeQ.length = 0;
  setQueuesForTest({
    renders: { add: async (_n, payload) => rendersQ.push(payload) },
    finalize: { add: async (_n, payload) => finalizeQ.push(payload) },
    reExport: { add: async () => undefined },
  });
  await storage.putFile("templates/santa/source.mp4", join(dir, "source.mp4"), "video/mp4");
});

afterAll(() => {
  setProvider(null);
  setStorage(null);
  setQueuesForTest(null);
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

/** Photos uploaded and a sheet job queued, nothing run yet. */
async function startSheet() {
  const assetIds: Types.ObjectId[] = [];
  for (let i = 0; i < 3; i += 1) {
    const key = `uploads/${userId}/p${i}.jpg`;
    await storage.putFile(key, join(dir, "photo.jpg"), "image/jpeg");
    const asset = await AssetRepo.create({ userId, storageKey: key });
    await AssetRepo.setModeration(asset._id, "ok");
    assetIds.push(asset._id);
  }
  return CharacterManager.create(userId, {
    label: "Me",
    assetIds,
    consentVersion: characterConsent.version,
  });
}

/** Submits the sheet job's one step and returns it, ready to be collected. */
async function submittedSheetStep(jobId: Types.ObjectId) {
  await Manager.runNextStep(jobId);
  rendersQ.length = 0;
  const [step] = await StepRepo.listByJob(jobId);
  if (!step) throw new Error("no step");
  return step;
}

async function makeReadyCharacter() {
  const assetIds: Types.ObjectId[] = [];
  for (let i = 0; i < 3; i += 1) {
    const key = `uploads/${userId}/p${i}.jpg`;
    await storage.putFile(key, join(dir, "photo.jpg"), "image/jpeg");
    const asset = await AssetRepo.create({ userId, storageKey: key });
    await AssetRepo.setModeration(asset._id, "ok");
    assetIds.push(asset._id);
  }
  const { character } = await CharacterManager.create(userId, {
    label: "Me",
    assetIds,
    consentVersion: characterConsent.version,
  });
  await drain();
  return CharacterRepo.findById(character._id, userId);
}

describe("sheet job", () => {
  it("turns three photos into four stored panels and a ready character", async () => {
    const character = await makeReadyCharacter();
    expect(character.status).toBe("ready");
    expect(character.sheetKeys).toHaveLength(4);
    expect(character.sheetKeys[0]).toMatch(/\/g1\/face\.png$/);
    for (const key of character.sheetKeys) expect(await storage.exists(key)).toBe(true);
    const submitted = fake.submitted.find((s) => s.kind === "sheet");
    expect(submitted?.req).toMatchObject({ quality: "high", size: { width: 3840, height: 2160 } });
    expect((submitted?.req as { photoUrls: string[] } | undefined)?.photoUrls).toHaveLength(3);
  });

  it("marks the character rejected when the vendor refuses the photos", async () => {
    fake.willRefuse = true;
    const character = await makeReadyCharacter();
    expect(character.status).toBe("rejected");
    expect(await balance()).toBe(1000);
    const jobs = await JobRepo.listByProject(new Types.ObjectId());
    expect(jobs).toHaveLength(0);
  });

  it("bumps the generation on a regenerate and keeps the old panels", async () => {
    const character = await makeReadyCharacter();
    const firstKeys = [...character.sheetKeys];
    await CharacterManager.regenerateSheet(character._id, userId);
    await drain();
    const again = await CharacterRepo.findById(character._id, userId);
    expect(again?.generation).toBe(2);
    expect(again?.sheetKeys[0]).toMatch(/\/g2\/face\.png$/);
    for (const key of firstKeys) expect(await storage.exists(key)).toBe(true);
  });
});

describe("storing a delivered result", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("releases the step on a storage error and stores it on the next collect", async () => {
    const { character, job } = await startSheet();
    const step = await submittedSheetStep(job._id);
    jest.spyOn(storage, "putFile").mockRejectedValueOnce(new Error("storage down"));

    await Manager.collectStep(step._id);
    const released = await StepRepo.findById(step._id);
    expect(released.status).toBe("submitted");
    expect(released.collectFailures).toBe(1);
    expect((await JobRepo.findById(job._id)).status).toBe("processing");

    await Manager.collectStep(step._id);
    expect((await StepRepo.findById(step._id)).status).toBe("completed");
    expect((await CharacterRepo.findById(character._id, userId)).status).toBe("ready");
  });

  it("leaves the claim held, not the job failed, when a database write in collect throws", async () => {
    const { job } = await startSheet();
    const step = await submittedSheetStep(job._id);
    jest.spyOn(storage, "putFile").mockRejectedValueOnce(new Error("storage down"));
    jest.spyOn(StepRepo, "releaseAfterFailure").mockRejectedValueOnce(new Error("mongo blip"));

    await expect(Manager.collectStep(step._id)).rejects.toThrow("mongo blip");

    const held = await StepRepo.findById(step._id);
    expect(held.status).toBe("collecting");
    expect(held.deliveredAt).not.toBeNull();
    expect((await JobRepo.findById(job._id)).status).toBe("processing");
  });

  it("fails the job as collect_failed once the retries run out, and deletes what it wrote", async () => {
    const { character, job } = await startSheet();
    const step = await submittedSheetStep(job._id);
    const keys = sheetStorageKeys(character._id.toString(), 1);
    const putFile = storage.putFile.bind(storage);
    jest.spyOn(storage, "putFile").mockImplementation(async (key, path, type) => {
      if (key !== keys.sheet) throw new Error("storage down");
      await putFile(key, path, type);
    });

    for (let i = 0; i < 3; i += 1) await Manager.collectStep(step._id);

    expect((await StepRepo.findById(step._id)).status).toBe("failed");
    const failed = await JobRepo.findById(job._id);
    expect(failed.failureCode).toBe("collect_failed");
    expect(failed.failureDetail).toBe("storing failed: storage down");
    expect((await CharacterRepo.findById(character._id, userId)).status).toBe("failed");
    expect(await storage.exists(keys.sheet)).toBe(false);
  });

  it("keeps a delivered step through a status outage without counting it as a failure", async () => {
    const { job } = await startSheet();
    const step = await submittedSheetStep(job._id);
    await RenderStep.updateOne({ _id: step._id }, { deliveredAt: new Date() });
    fake.unreachableCalls = 5;

    for (let i = 0; i < 5; i += 1) await Manager.collectStep(step._id);

    const released = await StepRepo.findById(step._id);
    expect(released.status).toBe("submitted");
    expect(released.collectFailures).toBe(0);
    expect((await JobRepo.findById(job._id)).status).toBe("processing");
  });

  it("gives up as collect_failed on a result delivered hours ago and never stored", async () => {
    const { job } = await startSheet();
    const step = await submittedSheetStep(job._id);
    await RenderStep.updateOne(
      { _id: step._id },
      { deliveredAt: new Date(Date.now() - 7 * 60 * 60 * 1000) }
    );

    await Manager.collectStep(step._id);

    expect((await StepRepo.findById(step._id)).status).toBe("failed");
    const failed = await JobRepo.findById(job._id);
    expect(failed.failureCode).toBe("collect_failed");
    expect(failed.failureDetail).toBe("Delivered 7 h ago and never stored");
  });

  it("fails at once as vendor_failed when the vendor's file can't be read", async () => {
    const { character, job } = await startSheet();
    const step = await submittedSheetStep(job._id);
    fake.sheetUrl = pathToFileURL(join(dir, "broken.png")).href;

    await Manager.collectStep(step._id);

    const collected = await StepRepo.findById(step._id);
    expect(collected.status).toBe("failed");
    expect(collected.collectFailures).toBe(0);
    expect((await JobRepo.findById(job._id)).failureCode).toBe("vendor_failed");
    expect((await CharacterRepo.findById(character._id, userId)).status).toBe("failed");
  });

  it("fails at once as vendor_failed when the sheet is too narrow to split", async () => {
    const { character, job } = await startSheet();
    const step = await submittedSheetStep(job._id);
    fake.sheetUrl = pathToFileURL(join(dir, "sliver.png")).href;

    await Manager.collectStep(step._id);

    const collected = await StepRepo.findById(step._id);
    expect(collected.status).toBe("failed");
    expect(collected.collectFailures).toBe(0);
    const failed = await JobRepo.findById(job._id);
    expect(failed.failureCode).toBe("vendor_failed");
    expect(failed.failureDetail).toMatch(/^The vendor's output can't be read/);
    expect(await storage.exists(sheetStorageKeys(character._id.toString(), 1).sheet)).toBe(false);
  });

  it("deletes a half-written sheet when the character is deleted between attempts", async () => {
    const { character, job } = await startSheet();
    const step = await submittedSheetStep(job._id);
    const keys = sheetStorageKeys(character._id.toString(), 1);
    const putFile = storage.putFile.bind(storage);
    const spy = jest.spyOn(storage, "putFile").mockImplementation(async (key, path, type) => {
      if (key !== keys.sheet) throw new Error("storage down");
      await putFile(key, path, type);
    });
    await Manager.collectStep(step._id);
    expect(await storage.exists(keys.sheet)).toBe(true);

    spy.mockRestore();
    await CharacterManager.deleteCharacter(character._id, userId);
    await Manager.collectStep(step._id);

    expect(await storage.exists(keys.sheet)).toBe(false);
    expect((await StepRepo.findById(step._id)).status).toBe("completed");
  });

  it("drops the sheet of a character deleted while it rendered", async () => {
    const { character, job } = await startSheet();
    const step = await submittedSheetStep(job._id);
    await CharacterManager.deleteCharacter(character._id, userId);

    await Manager.collectStep(step._id);
    await drain();

    const done = await StepRepo.findById(step._id);
    expect(done.status).toBe("completed");
    expect(done.artifactKey).toBeNull();
    expect((await JobRepo.findById(job._id)).status).toBe("completed");
  });
});

describe("render job", () => {
  it("edits the source with the sheet, overlays the name, and completes the project", async () => {
    const template = await makeTemplate();
    const character = await makeReadyCharacter();
    fake.submitted.length = 0;

    const project = await ProjectManager.create(userId, {
      templateId: template._id,
      characterIds: [character._id],
      fieldValues: { name: "Noam" },
    });
    expect(project.shareSlug).toMatch(/^noam-[0-9a-f]{16}$/);

    const job = await ProjectManager.requestRender(project._id, userId);
    expect((await ProjectRepo.findById(project._id, userId))?.status).toBe("rendering");
    await drain();

    const done = await ProjectRepo.findById(project._id, userId);
    expect(done?.status).toBe("complete");
    expect(done?.masterKey).toMatch(/\/master\.mp4$/);
    expect(done?.exportKey).toBe(`projects/${project._id}/${job._id}/export.mp4`);
    expect(done?.posterKey).toBe(`projects/${project._id}/${job._id}/poster.jpg`);
    expect(done?.overlayConfig).toMatchObject({
      font: overlayFontSchema.enum.playfair,
      position: overlayPositionSchema.enum["lower-third"],
    });
    expect(done?.overlayConfig).not.toHaveProperty("line1");

    const exportPath = join(dir, "check-export.mp4");
    await storage.getToFile(done?.exportKey as string, exportPath);
    expect(await probeDuration(exportPath)).toBeCloseTo(3, 1);

    const edit = fake.submitted.find((s) => s.kind === "edit");
    const req = edit?.req as { prompt: string; referenceImageUrls: string[]; seed: number };
    expect(req.referenceImageUrls).toHaveLength(4);
    expect(req.prompt).toContain("Image 1 is the face; Image 2, Image 3, Image 4 the body.");
    expect(req.prompt).toContain("Edit Video 1");
    expect(req.seed).toBe(42);

    const jobs = await JobRepo.listByProject(project._id);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.status).toBe("completed");
    expect(jobs[0]?.billableUnits).toBe(1);
    const steps = await StepRepo.listByJob(jobs[0]?._id as Types.ObjectId);
    expect(steps.map((s) => s.status)).toEqual(["completed", "completed"]);
    expect(steps[0]?.estimatedCostUsd).toBeGreaterThan(0);
    expect(jobs[0]?.estimatedCostUsd).toBe(steps[0]?.estimatedCostUsd);
  });

  it("draws the words from fieldValues, placed by the template's lineFields", () => {
    const style = {
      font: overlayFontSchema.enum.playfair,
      color: "#FFFFFF",
      position: overlayPositionSchema.enum.centre,
      showAt: 1,
    } as const;
    const values = new Map([
      ["name", "Noam"],
      ["date", "2026"],
    ]);
    expect(overlaySpec(["date", "name"], values, style)).toMatchObject({
      line1: "2026",
      line2: "Noam",
    });
    expect(overlaySpec(["name"], values, style)).toMatchObject({ line1: "Noam", line2: "" });
    expect(overlaySpec(["missing"], values, style)).toMatchObject({ line1: "", line2: "" });
  });

  it("fails a job in flight when the vendor was switched", async () => {
    const template = await makeTemplate();
    const character = await makeReadyCharacter();
    const project = await ProjectManager.create(userId, {
      templateId: template._id,
      characterIds: [character._id],
      fieldValues: { name: "Noam" },
    });
    await ProjectManager.requestRender(project._id, userId);
    await Manager.runNextStep(new Types.ObjectId(rendersQ.shift()?.jobId));
    const other = new FakeProvider();
    Object.defineProperty(other, "name", { value: "other-vendor" });
    setProvider(other);
    const [job] = await JobRepo.listByProject(project._id);
    const [step] = await StepRepo.listByJob(job?._id as Types.ObjectId);
    await Manager.collectStep(step?._id as Types.ObjectId);
    const failed = await JobRepo.findById(job?._id as Types.ObjectId);
    expect(failed?.failureCode).toBe("vendor_failed");
    expect(failed?.failureDetail).toBe(
      "Submitted on fake, but the current provider is other-vendor"
    );
    expect(other.submitted).toHaveLength(0);
  });

  it("fails duration_mismatch when the vendor returns the wrong length", async () => {
    const template = await makeTemplate();
    const character = await makeReadyCharacter();
    fake.outputUrl = pathToFileURL(join(dir, "output-long.mp4")).href;
    const project = await ProjectManager.create(userId, {
      templateId: template._id,
      characterIds: [character._id],
      fieldValues: { name: "Noam" },
    });
    await ProjectManager.requestRender(project._id, userId);
    await drain();
    const failed = await ProjectRepo.findById(project._id, userId);
    expect(failed?.status).toBe("failed");
    expect(failed?.failureCode).toBe("duration_mismatch");
    const [job] = await JobRepo.listByProject(project._id);
    expect(job?.failureDetail).toMatch(/5\.00s for a 3s template/);
    expect(await balance()).toBe(999);
  });

  it("maps a vendor refusal to nsfw", async () => {
    const template = await makeTemplate();
    const character = await makeReadyCharacter();
    fake.willRefuse = true;
    const project = await ProjectManager.create(userId, {
      templateId: template._id,
      characterIds: [character._id],
      fieldValues: { name: "Noam" },
    });
    await ProjectManager.requestRender(project._id, userId);
    await drain();
    const [job] = await JobRepo.listByProject(project._id);
    expect(job?.status).toBe("nsfw");
    expect((await ProjectRepo.findById(project._id, userId))?.failureCode).toBe("nsfw");
  });

  it("refuses to render while a character's sheet is not ready", async () => {
    const template = await makeTemplate();
    const character = await makeReadyCharacter();
    await CharacterRepo.setStatus(character._id, "pending");
    const project = await ProjectManager.create(userId, {
      templateId: template._id,
      characterIds: [character._id],
      fieldValues: { name: "Noam" },
    });
    await expect(ProjectManager.requestRender(project._id, userId)).rejects.toMatchObject({
      code: "character_not_ready",
    });
  });

  it("refuses a second render while one is in flight", async () => {
    const template = await makeTemplate();
    const character = await makeReadyCharacter();
    const project = await ProjectManager.create(userId, {
      templateId: template._id,
      characterIds: [character._id],
      fieldValues: { name: "Noam" },
    });
    await ProjectManager.requestRender(project._id, userId);
    await expect(ProjectManager.requestRender(project._id, userId)).rejects.toMatchObject({
      code: "render_in_progress",
    });
  });
});

describe("webhook and reconciler", () => {
  async function submittedEditStep() {
    const template = await makeTemplate();
    const character = await makeReadyCharacter();
    const project = await ProjectManager.create(userId, {
      templateId: template._id,
      characterIds: [character._id],
      fieldValues: { name: "Noam" },
    });
    await ProjectManager.requestRender(project._id, userId);
    const r = rendersQ.shift();
    await Manager.runNextStep(new Types.ObjectId(r?.jobId));
    const [job] = await JobRepo.listByProject(project._id);
    if (job === undefined) throw new Error("no job");
    const [step] = await StepRepo.listByJob(job._id);
    if (step === undefined || step.vendorRequestId == null) throw new Error("not submitted");
    return { project, job, step };
  }

  it("enqueues once for a known step and ignores repeats and strangers", async () => {
    const { step } = await submittedEditStep();
    expect(
      await Manager.onWebhook({
        providerJobId: step.vendorRequestId as string,
      })
    ).toBe("enqueued");
    expect(finalizeQ).toHaveLength(1);
    await drain();
    expect(
      await Manager.onWebhook({
        providerJobId: step.vendorRequestId as string,
      })
    ).toBe("ignored");
    expect(await Manager.onWebhook({ providerJobId: "nope" })).toBe("unknown");
    expect(finalizeQ).toHaveLength(0);
  });

  it("polls a step that has been quiet and times out one that has been quiet too long", async () => {
    const { step, project } = await submittedEditStep();
    const now = Date.now();
    await RenderStep.updateOne({ _id: step._id }, { submittedAt: new Date(now - 3 * 60 * 1000) });
    expect(await Manager.reconcile(new Date(now))).toMatchObject({ polled: 1, timedOut: 0 });
    expect(finalizeQ).toHaveLength(1);
    finalizeQ.length = 0;

    await RenderStep.updateOne({ _id: step._id }, { submittedAt: new Date(now - 81 * 60 * 1000) });
    fake.runningCalls = 1;
    expect(await Manager.reconcile(new Date(now))).toMatchObject({ polled: 0, timedOut: 1 });
    expect((await ProjectRepo.findById(project._id, userId))?.failureCode).toBe("vendor_timeout");
  });

  it("leaves a step alone when finalize runs before the vendor is done", async () => {
    const { step, job } = await submittedEditStep();
    fake.runningCalls = 1;
    await Manager.collectStep(step._id);
    expect((await StepRepo.findById(step._id))?.status).toBe("submitted");
    expect((await JobRepo.findById(job._id))?.status).toBe("processing");
  });
});

describe("recording a submit", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("records the submit when the write fails once and then lands", async () => {
    const { job } = await startSheet();
    const markSubmitted = jest
      .spyOn(StepRepo, "markSubmitted")
      .mockRejectedValueOnce(new Error("mongo blip"));

    await Manager.runNextStep(job._id);

    expect(markSubmitted).toHaveBeenCalledTimes(2);
    expect(fake.submitted).toHaveLength(1);
    const [step] = await StepRepo.listByJob(job._id);
    expect(step?.status).toBe("submitted");
    expect(step?.vendorRequestId).toBe(fake.submitted[0]?.ref.providerJobId);
    expect((await JobRepo.findById(job._id)).status).toBe("processing");
  }, 15_000);

  it("fails as stalled and logs the orphaned request id when the write never lands", async () => {
    const { character, job } = await startSheet();
    const markSubmitted = jest
      .spyOn(StepRepo, "markSubmitted")
      .mockRejectedValue(new Error("mongo blip"));
    const logged = jest.spyOn(console, "error").mockImplementation(() => {});

    await Manager.runNextStep(job._id);

    expect(markSubmitted).toHaveBeenCalledTimes(3);
    expect(fake.submitted).toHaveLength(1);
    const vendorRequestId = fake.submitted[0]?.ref.providerJobId as string;
    const [step] = await StepRepo.listByJob(job._id);
    expect(step?.status).toBe("failed");
    const failed = await JobRepo.findById(job._id);
    expect(failed.status).toBe("failed");
    expect(failed.failureCode).toBe("stalled");
    expect((await CharacterRepo.findById(character._id, userId)).status).toBe("failed");
    expect(logged).toHaveBeenCalledWith(
      expect.stringMatching(new RegExp(`${vendorRequestId}.*orphaned`))
    );
  }, 15_000);

  it("doesn't call a request orphaned when the first write landed and only its reply was lost", async () => {
    const { job } = await startSheet();
    const real = StepRepo.markSubmitted.bind(StepRepo);
    jest.spyOn(StepRepo, "markSubmitted").mockImplementationOnce(async (id, fields) => {
      await real(id, fields);
      throw new Error("reply lost");
    });
    const logged = jest.spyOn(console, "error").mockImplementation(() => {});

    await Manager.runNextStep(job._id);

    const [step] = await StepRepo.listByJob(job._id);
    expect(step?.status).toBe("submitted");
    expect((await JobRepo.findById(job._id)).status).toBe("processing");
    expect(logged).not.toHaveBeenCalledWith(expect.stringContaining("orphaned"));
  }, 15_000);

  it("fails as vendor_failed when the vendor call itself fails", async () => {
    const { job } = await startSheet();
    jest.spyOn(fake, "submitSheet").mockRejectedValueOnce(new Error("fal: 422"));

    await Manager.runNextStep(job._id);

    const failed = await JobRepo.findById(job._id);
    expect(failed.failureCode).toBe("vendor_failed");
    expect(failed.failureDetail).toBe("fal: 422");
  });

  it("fails as stalled when our side fails before the vendor call", async () => {
    const { job } = await startSheet();
    jest.spyOn(storage, "signedGetUrl").mockRejectedValueOnce(new Error("storage down"));

    await Manager.runNextStep(job._id);

    expect(fake.submitted).toHaveLength(0);
    expect((await JobRepo.findById(job._id)).failureCode).toBe("stalled");
  });
});

describe("overlay step", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  /** A render job whose edit step is stored and whose ffmpeg step is handed to finalize. */
  async function ffmpegStepHandedOff() {
    const template = await makeTemplate();
    const character = await makeReadyCharacter();
    const project = await ProjectManager.create(userId, {
      templateId: template._id,
      characterIds: [character._id],
      fieldValues: { name: "Noam" },
    });
    await ProjectManager.requestRender(project._id, userId);
    const [job] = await JobRepo.listByProject(project._id);
    if (job === undefined) throw new Error("no job");
    const [edit, ffmpeg] = await StepRepo.listByJob(job._id);
    if (edit === undefined || ffmpeg === undefined) throw new Error("no steps");
    await Manager.runNextStep(job._id);
    await Manager.collectStep(edit._id);
    await Manager.runNextStep(job._id);
    rendersQ.length = 0;
    finalizeQ.length = 0;
    expect((await StepRepo.findById(ffmpeg._id)).status).toBe("submitted");
    return { project, job, step: ffmpeg };
  }

  it("releases the claim at once on a storage error, and completes on the next collect", async () => {
    const { project, job, step } = await ffmpegStepHandedOff();
    const putFile = storage.putFile.bind(storage);
    let failed = false;
    jest.spyOn(storage, "putFile").mockImplementation(async (key, path, type) => {
      if (!failed && key.endsWith("/export.mp4")) {
        failed = true;
        throw new Error("storage down");
      }
      await putFile(key, path, type);
    });

    await Manager.collectStep(step._id);

    expect((await JobRepo.findById(job._id)).status).toBe("processing");
    expect((await ProjectRepo.findById(project._id, userId)).status).toBe("rendering");
    const released = await StepRepo.findById(step._id);
    expect(released.status).toBe("submitted");
    expect(released.collectFailures).toBe(1);

    await Manager.collectStep(step._id);
    await drain();
    expect((await StepRepo.findById(step._id)).status).toBe("completed");
    expect((await ProjectRepo.findById(project._id, userId)).status).toBe("complete");
  });

  it("fails as ffmpeg_error once the overlay has failed three times", async () => {
    const { project, job, step } = await ffmpegStepHandedOff();
    await RenderStep.updateOne({ _id: step._id }, { collectFailures: 3 });

    await Manager.collectStep(step._id);

    expect((await StepRepo.findById(step._id)).status).toBe("failed");
    expect((await JobRepo.findById(job._id)).failureCode).toBe("ffmpeg_error");
    const failed = await ProjectRepo.findById(project._id, userId);
    expect(failed.status).toBe("failed");
    expect(failed.failureCode).toBe("ffmpeg_error");
  });

  it("fails at once as ffmpeg_error when there is no master to overlay", async () => {
    const { project, job, step } = await ffmpegStepHandedOff();
    await RenderStep.updateOne({ jobId: job._id, stepIndex: 0 }, { artifactKey: null });
    await Project.updateOne({ _id: project._id }, { masterKey: null });

    await Manager.collectStep(step._id);

    const collected = await StepRepo.findById(step._id);
    expect(collected.status).toBe("failed");
    expect(collected.collectFailures).toBe(0);
    const failed = await JobRepo.findById(job._id);
    expect(failed.failureCode).toBe("ffmpeg_error");
    expect(failed.failureDetail).toBe("No master to overlay");
    expect((await ProjectRepo.findById(project._id, userId)).status).toBe("failed");
  });
});

describe("twenty at once", () => {
  it("completes every project with nothing dropped", async () => {
    const template = await makeTemplate();
    const character = await makeReadyCharacter();
    const projects = [];
    for (let i = 0; i < 20; i += 1) {
      const project = await ProjectManager.create(userId, {
        templateId: template._id,
        characterIds: [character._id],
        fieldValues: { name: `Guest ${i}` },
      });
      await ProjectManager.requestRender(project._id, userId);
      projects.push(project);
    }
    await drain();
    const statuses = await Promise.all(
      projects.map(async (p) => (await ProjectRepo.findById(p._id, userId))?.status)
    );
    expect(statuses).toEqual(Array(20).fill("complete"));
    expect(fake.submitted.filter((s) => s.kind === "edit")).toHaveLength(20);
  }, 120_000);
});
