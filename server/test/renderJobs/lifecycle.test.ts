import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Types } from "mongoose";
import { Repo as AssetRepo } from "../../src/assets/repo.js";
import { Manager as CharacterManager } from "../../src/characters/manager.js";
import { Repo as CharacterRepo } from "../../src/characters/repo.js";
import { type FinalizeJob, type RendersJob, setQueuesForTest } from "../../src/config/queues.js";
import { probeDuration } from "../../src/media/probe.js";
import { Manager as ProjectManager } from "../../src/projects/manager.js";
import { Repo as ProjectRepo } from "../../src/projects/repo.js";
import { Manager, overlaySpec } from "../../src/renderJobs/manager.js";
import { Repo as JobRepo } from "../../src/renderJobs/repo.js";
import { RenderStep } from "../../src/renderSteps/model.js";
import { Repo as StepRepo } from "../../src/renderSteps/repo.js";
import { DiskStorage } from "../../src/storage/disk.js";
import { setStorage } from "../../src/storage/index.js";
import { Repo as TemplateRepo } from "../../src/templates/repo.js";
import { FakeProvider } from "../../src/video/fake.js";
import { setProvider } from "../../src/video/index.js";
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
 * Runs whatever is queued until both queues are empty — a synchronous
 * stand-in for the two workers. After a submit, the vendor's webhook is
 * played back for the step, which is what fal would do a minute later.
 */
async function drain(): Promise<void> {
  while (rendersQ.length > 0 || finalizeQ.length > 0) {
    const r = rendersQ.shift();
    if (r !== undefined) {
      await Manager.runNextStep(r.jobId);
      for (const step of await StepRepo.listByJob(r.jobId)) {
        if (step.status === "submitted" && step.vendorRequestId != null) {
          await Manager.onWebhook({ providerJobId: step.vendorRequestId, ok: true, error: null });
        }
      }
    }
    const f = finalizeQ.shift();
    if (f !== undefined) await Manager.collectStep(f.stepId);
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
  setQueuesForTest(
    { add: async (_n, data) => rendersQ.push(data) },
    { add: async (_n, data) => finalizeQ.push(data) }
  );
  await storage.putFile("templates/santa/source.mp4", join(dir, "source.mp4"), "video/mp4");
});

afterAll(() => {
  setProvider(null);
  setStorage(null);
  setQueuesForTest(null, null);
});

async function makeTemplate() {
  return TemplateRepo.create({
    slug: "santa",
    title: "Santa",
    version: 1,
    occasions: ["christmas"],
    sourceVideoKey: "templates/santa/source.mp4",
    previewKey: "templates/santa/preview.mp4",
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
          font: "playfair",
          color: "#F5E6C8",
          position: "lower-third",
          fadeInAt: 1,
        },
      },
    ],
  });
}

async function makeReadyCharacter() {
  const assetIds: Types.ObjectId[] = [];
  for (let i = 0; i < 3; i += 1) {
    const key = `uploads/${userId}/p${i}.jpg`;
    await storage.putFile(key, join(dir, "photo.jpg"), "image/jpeg");
    const asset = await AssetRepo.create({
      userId,
      storageKey: key,
      kind: "face",
      angle: null,
      qualityChecks: null,
      moderation: "ok",
    });
    assetIds.push(asset._id);
  }
  const { character } = await CharacterManager.create(userId, {
    label: "Me",
    assetIds: assetIds.map(String),
    consentWording: "This is me.",
  });
  await drain();
  const ready = await CharacterRepo.findById(character._id);
  if (ready === null) throw new Error("character vanished");
  return ready;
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
    const jobs = await JobRepo.listByProject(new Types.ObjectId());
    expect(jobs).toHaveLength(0);
  });

  it("bumps the generation on a regenerate and keeps the old panels", async () => {
    const character = await makeReadyCharacter();
    const firstKeys = [...character.sheetKeys];
    await CharacterManager.regenerateSheet(character);
    await drain();
    const again = await CharacterRepo.findById(character._id);
    expect(again?.generation).toBe(2);
    expect(again?.sheetKeys[0]).toMatch(/\/g2\/face\.png$/);
    for (const key of firstKeys) expect(await storage.exists(key)).toBe(true);
  });
});

describe("render job", () => {
  it("edits the source with the sheet, overlays the name, and completes the project", async () => {
    const template = await makeTemplate();
    const character = await makeReadyCharacter();
    fake.submitted.length = 0;

    const project = await ProjectManager.create(userId, {
      templateId: template._id.toString(),
      characterIds: [character._id.toString()],
      fieldValues: { name: "Noam" },
    });
    expect(project.shareSlug).toMatch(/^noam-[0-9a-f]{12}$/);

    await ProjectManager.requestRender(project);
    expect((await ProjectRepo.findById(project._id))?.status).toBe("rendering");
    await drain();

    const done = await ProjectRepo.findById(project._id);
    expect(done?.status).toBe("complete");
    expect(done?.masterKey).toMatch(/\/master\.mp4$/);
    expect(done?.exportKey).toBe(`projects/${project._id}/export.mp4`);
    expect(done?.posterKey).toBe(`projects/${project._id}/poster.jpg`);
    expect(done?.overlayConfig).toMatchObject({ font: "playfair", position: "lower-third" });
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
    const style = { font: "playfair", color: "#FFFFFF", position: "centre", fadeInAt: 1 } as const;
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
      templateId: template._id.toString(),
      characterIds: [character._id.toString()],
      fieldValues: { name: "Noam" },
    });
    await ProjectManager.requestRender(project);
    await Manager.runNextStep(rendersQ.shift()?.jobId as string);
    const other = new FakeProvider();
    Object.defineProperty(other, "name", { value: "other-vendor" });
    setProvider(other);
    const [job] = await JobRepo.listByProject(project._id);
    const [step] = await StepRepo.listByJob(job?._id as Types.ObjectId);
    await Manager.collectStep(step?._id.toString() as string);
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
      templateId: template._id.toString(),
      characterIds: [character._id.toString()],
      fieldValues: { name: "Noam" },
    });
    await ProjectManager.requestRender(project);
    await drain();
    const failed = await ProjectRepo.findById(project._id);
    expect(failed?.status).toBe("failed");
    expect(failed?.failureCode).toBe("duration_mismatch");
    const [job] = await JobRepo.listByProject(project._id);
    expect(job?.failureDetail).toMatch(/5\.00s for a 3s template/);
  });

  it("maps a vendor refusal to nsfw", async () => {
    const template = await makeTemplate();
    const character = await makeReadyCharacter();
    fake.willRefuse = true;
    const project = await ProjectManager.create(userId, {
      templateId: template._id.toString(),
      characterIds: [character._id.toString()],
      fieldValues: { name: "Noam" },
    });
    await ProjectManager.requestRender(project);
    await drain();
    const [job] = await JobRepo.listByProject(project._id);
    expect(job?.status).toBe("nsfw");
    expect((await ProjectRepo.findById(project._id))?.failureCode).toBe("nsfw");
  });

  it("refuses to render while a character's sheet is not ready", async () => {
    const template = await makeTemplate();
    const character = await makeReadyCharacter();
    await CharacterRepo.setStatus(character._id, "pending");
    const project = await ProjectManager.create(userId, {
      templateId: template._id.toString(),
      characterIds: [character._id.toString()],
      fieldValues: { name: "Noam" },
    });
    await expect(ProjectManager.requestRender(project)).rejects.toMatchObject({
      code: "character_not_ready",
    });
  });

  it("refuses a second render while one is in flight", async () => {
    const template = await makeTemplate();
    const character = await makeReadyCharacter();
    const project = await ProjectManager.create(userId, {
      templateId: template._id.toString(),
      characterIds: [character._id.toString()],
      fieldValues: { name: "Noam" },
    });
    await ProjectManager.requestRender(project);
    const rendering = await ProjectRepo.findById(project._id);
    await expect(ProjectManager.requestRender(rendering as never)).rejects.toMatchObject({
      code: "render_in_progress",
    });
  });
});

describe("webhook and reconciler", () => {
  async function submittedEditStep() {
    const template = await makeTemplate();
    const character = await makeReadyCharacter();
    const project = await ProjectManager.create(userId, {
      templateId: template._id.toString(),
      characterIds: [character._id.toString()],
      fieldValues: { name: "Noam" },
    });
    await ProjectManager.requestRender(project);
    const r = rendersQ.shift();
    await Manager.runNextStep(r?.jobId as string);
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
        ok: true,
        error: null,
      })
    ).toBe("enqueued");
    expect(finalizeQ).toHaveLength(1);
    await drain();
    expect(
      await Manager.onWebhook({
        providerJobId: step.vendorRequestId as string,
        ok: true,
        error: null,
      })
    ).toBe("ignored");
    expect(await Manager.onWebhook({ providerJobId: "nope", ok: true, error: null })).toBe(
      "unknown"
    );
    expect(finalizeQ).toHaveLength(0);
  });

  it("polls a step that has been quiet and times out one that has been quiet too long", async () => {
    const { step, project } = await submittedEditStep();
    const now = Date.now();
    await RenderStep.updateOne({ _id: step._id }, { submittedAt: new Date(now - 3 * 60 * 1000) });
    expect(await Manager.reconcile(new Date(now))).toEqual({ polled: 1, timedOut: 0 });
    expect(finalizeQ).toHaveLength(1);
    finalizeQ.length = 0;

    await RenderStep.updateOne({ _id: step._id }, { submittedAt: new Date(now - 25 * 60 * 1000) });
    expect(await Manager.reconcile(new Date(now))).toEqual({ polled: 0, timedOut: 1 });
    expect((await ProjectRepo.findById(project._id))?.failureCode).toBe("vendor_timeout");
  });

  it("leaves a step alone when finalize runs before the vendor is done", async () => {
    const { step, job } = await submittedEditStep();
    fake.pendingCalls = 1;
    await Manager.collectStep(step._id.toString());
    expect((await StepRepo.findById(step._id))?.status).toBe("submitted");
    expect((await JobRepo.findById(job._id))?.status).toBe("processing");
  });
});

describe("twenty at once", () => {
  it("completes every project with nothing dropped", async () => {
    const template = await makeTemplate();
    const character = await makeReadyCharacter();
    const projects = [];
    for (let i = 0; i < 20; i += 1) {
      const project = await ProjectManager.create(userId, {
        templateId: template._id.toString(),
        characterIds: [character._id.toString()],
        fieldValues: { name: `Guest ${i}` },
      });
      await ProjectManager.requestRender(project);
      projects.push(project);
    }
    await drain();
    const statuses = await Promise.all(
      projects.map(async (p) => (await ProjectRepo.findById(p._id))?.status)
    );
    expect(statuses).toEqual(Array(20).fill("complete"));
    expect(fake.submitted.filter((s) => s.kind === "edit")).toHaveLength(20);
  }, 120_000);
});
