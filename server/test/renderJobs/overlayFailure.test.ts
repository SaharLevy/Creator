import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { copyFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  characterConsent,
  failureCodeSchema,
  overlayFontSchema,
  overlayPositionSchema,
} from "@creator/shared";
import { jest } from "@jest/globals";
import { Types } from "mongoose";
import type { FinalizeJob, RendersJob } from "../../src/config/queues.js";
import type { ExportSpec } from "../../src/media/overlay.js";
import { fund } from "../setup/credits.js";
import { useMongo } from "../setup/mongo.js";

/**
 * Whose fault a failed overlay is. ffmpeg that ran and exited with an error
 * rejected its input, and the job fails at once as `ffmpeg_error`; ffmpeg
 * that never started or was killed (the encode timeout) is ours, and the
 * claim is released and counted so the collect is retried. `overlay.js` is mocked so a test can throw the exact
 * error `execFile` would; otherwise it copies the master through as the
 * export. The mock has to be installed before the modules that import it
 * load, so they are imported below it, not at the top.
 */
let exportFailure: Error | null = null;
let posterFailure: Error | null = null;
let lastExport: ExportSpec | null = null;

jest.unstable_mockModule("../../src/media/overlay.js", () => ({
  renderExport: async (spec: ExportSpec) => {
    if (exportFailure) throw exportFailure;
    lastExport = spec;
    await copyFile(spec.masterPath, spec.outPath);
  },
  posterFrame: async (_exportPath: string, outPath: string) => {
    if (posterFailure) throw posterFailure;
    await writeFile(outPath, "poster");
  },
}));

const { Repo: AssetRepo } = await import("../../src/assets/repo.js");
const { Manager: CharacterManager } = await import("../../src/characters/manager.js");
const { setQueuesForTest } = await import("../../src/config/queues.js");
const { Manager: ProjectManager } = await import("../../src/projects/manager.js");
const { Repo: ProjectRepo } = await import("../../src/projects/repo.js");
const { Manager } = await import("../../src/renderJobs/manager.js");
const { Repo: JobRepo } = await import("../../src/renderJobs/repo.js");
const { Repo: StepRepo } = await import("../../src/renderSteps/repo.js");
const { DiskStorage } = await import("../../src/storage/disk.js");
const { getStorage, setStorage } = await import("../../src/storage/index.js");
const { Template } = await import("../../src/templates/model.js");
const { Project } = await import("../../src/projects/model.js");
const { Repo: TemplateRepo } = await import("../../src/templates/repo.js");
const { FakeProvider } = await import("../../src/video/fake.js");
const { setProvider } = await import("../../src/video/index.js");

useMongo();

let dir: string;
let fake: InstanceType<typeof FakeProvider>;
const rendersQ: RendersJob[] = [];
const finalizeQ: FinalizeJob[] = [];
const reExportQ: FinalizeJob[] = [];
const userId = new Types.ObjectId();

beforeEach(() => fund(userId));

/** The error `execFile` gives when the process exited, never started, or was killed. */
function execError(fields: { code: string | number | null; signal: string | null }): Error {
  return Object.assign(new Error("Command failed: ffmpeg"), fields);
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "creator-overlay-fail-"));
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "color=c=gray:s=180x320:d=3:r=30",
    "-pix_fmt",
    "yuv420p",
    join(dir, "output.mp4"),
  ]);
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
});

beforeEach(() => {
  exportFailure = null;
  posterFailure = null;
  rmSync(join(dir, "storage"), { recursive: true, force: true });
  setStorage(new DiskStorage(join(dir, "storage")));
  fake = new FakeProvider();
  fake.outputUrl = pathToFileURL(join(dir, "output.mp4")).href;
  fake.sheetUrl = pathToFileURL(join(dir, "sheet.png")).href;
  setProvider(fake);
  rendersQ.length = 0;
  finalizeQ.length = 0;
  reExportQ.length = 0;
  lastExport = null;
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
      { type: "edit", promptTemplate: "Edit Video 1: the man is replaced by {{face:0}}." },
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

/** A character whose sheet job has run to completion. */
async function makeReadyCharacter() {
  const assetIds: Types.ObjectId[] = [];
  for (let i = 0; i < 3; i += 1) {
    const asset = await AssetRepo.create({ userId, storageKey: `uploads/${userId}/p${i}.jpg` });
    await AssetRepo.setModeration(asset._id, "ok");
    assetIds.push(asset._id);
  }
  const { character, job } = await CharacterManager.create(userId, {
    label: "Me",
    assetIds,
    consentVersion: characterConsent.version,
  });
  await Manager.runNextStep(job._id);
  const [step] = await StepRepo.listByJob(job._id);
  if (!step) throw new Error("no sheet step");
  await Manager.collectStep(step._id);
  await Manager.runNextStep(job._id);
  return character;
}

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
  if (!job) throw new Error("no job");
  const [edit, ffmpeg] = await StepRepo.listByJob(job._id);
  if (!edit || !ffmpeg) throw new Error("no steps");
  await Manager.runNextStep(job._id);
  await Manager.collectStep(edit._id);
  await Manager.runNextStep(job._id);
  expect((await StepRepo.findById(ffmpeg._id)).status).toBe("submitted");
  return { project, job, step: ffmpeg };
}

describe("ffmpeg failing on the overlay step", () => {
  it("completes the project when the overlay runs", async () => {
    const { project, job, step } = await ffmpegStepHandedOff();

    await Manager.collectStep(step._id);
    await Manager.runNextStep(job._id);

    expect((await StepRepo.findById(step._id)).status).toBe("completed");
    expect((await ProjectRepo.findById(project._id, userId)).status).toBe("complete");
  });

  it.each([
    ["the export", "export"],
    ["the poster frame", "poster"],
  ])("fails at once as ffmpeg_error when ffmpeg exits with an error on %s", async (_, which) => {
    const { project, job, step } = await ffmpegStepHandedOff();
    const exited = execError({ code: 1, signal: null });
    if (which === "export") exportFailure = exited;
    else posterFailure = exited;

    await Manager.collectStep(step._id);

    const collected = await StepRepo.findById(step._id);
    expect(collected.status).toBe("failed");
    expect(collected.collectFailures).toBe(0);
    const failed = await JobRepo.findById(job._id);
    expect(failed.status).toBe("failed");
    expect(failed.failureCode).toBe("ffmpeg_error");
    expect(failed.failureDetail).toMatch(/^The overlay failed/);
    const failedProject = await ProjectRepo.findById(project._id, userId);
    expect(failedProject.status).toBe("failed");
    expect(failedProject.failureCode).toBe("ffmpeg_error");
  });

  it.each([
    ["was killed by the encode timeout", execError({ code: null, signal: "SIGKILL" })],
    ["was stopped by a signal it caught (exit 255)", execError({ code: 255, signal: null })],
    ["never started (ENOENT)", execError({ code: "ENOENT", signal: null })],
  ])("releases the claim and counts a failure when ffmpeg %s", async (_, failure) => {
    const { project, job, step } = await ffmpegStepHandedOff();
    exportFailure = failure;

    await Manager.collectStep(step._id);

    const released = await StepRepo.findById(step._id);
    expect(released.status).toBe("submitted");
    expect(released.collectFailures).toBe(1);
    expect((await JobRepo.findById(job._id)).status).toBe("processing");
    expect((await ProjectRepo.findById(project._id, userId)).status).toBe("rendering");
  });
});

describe("re-export", () => {
  const look = {
    font: overlayFontSchema.enum.playfair,
    color: "#FFFFFF",
    position: overlayPositionSchema.enum.centre,
    showAt: 2,
  } as const;

  afterEach(() => {
    jest.restoreAllMocks();
  });

  /** A finished render, then the overlay route's work: the project claimed and a re-export queued. */
  async function reExportQueued() {
    const { project, job, step } = await ffmpegStepHandedOff();
    await Manager.collectStep(step._id);
    await Manager.runNextStep(job._id);
    await ProjectManager.updateOverlay(project._id, userId, {
      overlayConfig: look,
      fieldValues: { name: "Noa" },
    });
    const queued = reExportQ.at(-1);
    if (!queued) throw new Error("no re-export queued");
    return { project, step: await StepRepo.findById(new Types.ObjectId(queued.stepId)) };
  }

  it("redraws the master with the new look and words, and completes the project", async () => {
    const { project, step } = await reExportQueued();
    const claimed = await ProjectRepo.findById(project._id, userId);
    expect(claimed.status).toBe("rendering");
    expect(claimed.exportKey && claimed.posterKey).toBeTruthy();

    await Manager.collectStep(step._id);
    await Manager.runNextStep(step.jobId);

    expect(lastExport?.overlay).toEqual({ line1: "Noa", line2: "", ...look });
    expect((await JobRepo.findById(step.jobId)).status).toBe("completed");
    const done = await ProjectRepo.findById(project._id, userId);
    expect(done.status).toBe("complete");
    expect(done.fieldValues.get("name")).toBe("Noa");
    expect(done.overlayConfig).toMatchObject(look);
    expect(done.pending).toBeNull();
    expect(await getStorage().exists(String(claimed.exportKey))).toBe(false);
    expect(await getStorage().exists(String(claimed.posterKey))).toBe(false);
    expect(await getStorage().exists(String(claimed.masterKey))).toBe(true);
  });

  it("draws the same answers when the redraw is collected again after its outputs were saved", async () => {
    const { project, step } = await reExportQueued();
    jest.spyOn(StepRepo, "markCompleted").mockRejectedValueOnce(new Error("mongo blip"));
    jest.spyOn(console, "error").mockImplementation(() => {});

    await Manager.collectStep(step._id);
    expect((await StepRepo.findById(step._id)).status).toBe("submitted");
    lastExport = null;
    await Manager.collectStep(step._id);
    await Manager.runNextStep(step.jobId);

    expect((lastExport as ExportSpec | null)?.overlay).toEqual({
      line1: "Noa",
      line2: "",
      ...look,
    });
    const done = await ProjectRepo.findById(project._id, userId);
    expect(done.status).toBe("complete");
    expect(done.fieldValues.get("name")).toBe("Noa");
    expect(done.overlayConfig).toMatchObject(look);
    expect(await getStorage().exists(String(done.exportKey))).toBe(true);
  });

  it("keeps a failed job's files when the project already points at them", async () => {
    const { project, step } = await reExportQueued();
    jest.spyOn(StepRepo, "markCompleted").mockRejectedValueOnce(new Error("mongo blip"));
    jest.spyOn(console, "error").mockImplementation(() => {});
    await Manager.collectStep(step._id);

    await Manager.failJob(await JobRepo.findById(step.jobId), failureCodeSchema.enum.stalled, null);

    const after = await ProjectRepo.findById(project._id, userId);
    expect(after.exportKey).toContain(`/${step.jobId}/`);
    expect(await getStorage().exists(String(after.exportKey))).toBe(true);
  });

  it("leaves a newer claim's pending change alone when a stale redraw is collected", async () => {
    const { project, step } = await reExportQueued();
    jest.spyOn(console, "error").mockImplementation(() => {});
    await Project.updateOne(
      { _id: project._id },
      { activeJobId: new Types.ObjectId(), pending: { fieldValues: { name: "Dana" } } }
    );

    const before = await ProjectRepo.findById(project._id, userId);
    const putFile = jest.spyOn(getStorage(), "putFile");

    await Manager.collectStep(step._id);

    const after = await ProjectRepo.findById(project._id, userId);
    expect(after.pending?.fieldValues?.get("name")).toBe("Dana");
    expect(after.fieldValues.get("name")).not.toBe("Noa");
    const keys = putFile.mock.calls.map(([key]) => key);
    expect(keys).toContain(`projects/${project._id}/${step.jobId}/export.mp4`);
    expect(keys).not.toContain(before.exportKey);
    expect(await getStorage().exists(String(before.exportKey))).toBe(true);
  });

  it("sends the vendor the pending diegetic answer, not the one the video shows", async () => {
    const template = await makeTemplate();
    await Template.updateOne(
      { _id: template._id },
      {
        $push: {
          fieldSchema: {
            key: "sign",
            label: "Sign",
            kind: "diegetic",
            inputType: "text",
            maxLength: 40,
            required: true,
          },
        },
        $set: { "pipeline.0.promptTemplate": "Edit Video 1: the sign reads {{field:sign}}." },
      }
    );
    const character = await makeReadyCharacter();
    const project = await ProjectManager.create(userId, {
      templateId: template._id,
      characterIds: [character._id],
      fieldValues: { name: "Noam", sign: "Merry Xmas" },
    });
    await Project.updateOne({ _id: project._id }, { masterKey: "projects/p/j/master.mp4" });

    const update = { fieldValues: { name: "Noam", sign: "New sign" } };
    const job = await ProjectManager.requestRender(project._id, userId, update);
    await Manager.runNextStep(job._id);

    const sent = fake.submitted.filter((s) => s.kind === "edit").map((s) => s.req);
    expect(sent).toMatchObject([{ prompt: "Edit Video 1: the sign reads New sign." }]);
  });

  it("keeps the last good master and its answers when a paid re-render fails at its overlay step", async () => {
    const first = await ffmpegStepHandedOff();
    await Manager.collectStep(first.step._id);
    await Manager.runNextStep(first.job._id);
    const goodMaster = (await ProjectRepo.findById(first.project._id, userId)).masterKey;
    expect(goodMaster).toMatch(new RegExp(`/${first.job._id}/master\\.mp4$`));

    await ProjectManager.requestRender(first.project._id, userId, {
      fieldValues: { name: "Noa" },
      overlayConfig: look,
    });
    const [second] = await JobRepo.listByProject(first.project._id);
    if (!second) throw new Error("no second job");
    const [edit, ffmpeg] = await StepRepo.listByJob(second._id);
    if (!edit || !ffmpeg) throw new Error("no steps");
    await Manager.runNextStep(second._id);
    await Manager.collectStep(edit._id);
    await Manager.runNextStep(second._id);
    exportFailure = execError({ code: 1, signal: null });
    await Manager.collectStep(ffmpeg._id);

    const failed = await ProjectRepo.findById(first.project._id, userId);
    expect(failed.status).toBe("failed");
    expect(failed.masterKey).toBe(goodMaster);
    expect(failed.fieldValues.get("name")).toBe("Noam");
    expect(failed.overlayConfig?.position).toBe(overlayPositionSchema.enum["lower-third"]);
    expect(failed.pending).toBeNull();
    expect(await getStorage().exists(String(goodMaster))).toBe(true);
    expect(
      await getStorage().exists(`projects/${first.project._id}/${second._id}/master.mp4`)
    ).toBe(false);

    exportFailure = null;
    await ProjectManager.updateOverlay(first.project._id, userId, { overlayConfig: look });
    const [redraw] = await JobRepo.listByProject(first.project._id);
    expect(redraw?.sourceVideoKey).toBe(goodMaster);
  });

  it("draws a paid re-render in the note and look sent with it", async () => {
    const first = await ffmpegStepHandedOff();
    const update = { fieldValues: { name: "Noa" }, overlayConfig: look };
    await expect(
      ProjectManager.requestRender(first.project._id, userId, update)
    ).rejects.toMatchObject({ code: "render_in_progress" });
    expect((await ProjectRepo.findById(first.project._id, userId)).overlayConfig).toBeFalsy();
    await Manager.collectStep(first.step._id);
    await Manager.runNextStep(first.job._id);

    const { masterKey: oldMaster } = await ProjectRepo.findById(first.project._id, userId);
    expect(oldMaster).toBeTruthy();
    await ProjectManager.requestRender(first.project._id, userId, update);
    const [second] = await JobRepo.listByProject(first.project._id);
    if (!second) throw new Error("no second job");
    const [edit, ffmpeg] = await StepRepo.listByJob(second._id);
    if (!edit || !ffmpeg) throw new Error("no steps");
    await Manager.runNextStep(second._id);
    await Manager.collectStep(edit._id);
    await Manager.runNextStep(second._id);
    await Manager.collectStep(ffmpeg._id);
    await Manager.runNextStep(second._id);

    expect(lastExport?.overlay).toEqual({ line1: "Noa", line2: "", ...look });
    const done = await ProjectRepo.findById(first.project._id, userId);
    expect(done.status).toBe("complete");
    expect(await getStorage().exists(String(oldMaster))).toBe(false);
    expect(await getStorage().exists(String(done.masterKey))).toBe(true);
  });

  it("fails the project as ffmpeg_error when the redraw fails", async () => {
    const { project, step } = await reExportQueued();
    exportFailure = execError({ code: 1, signal: null });

    await Manager.collectStep(step._id);

    expect((await JobRepo.findById(step.jobId)).failureCode).toBe("ffmpeg_error");
    const failed = await ProjectRepo.findById(project._id, userId);
    expect(failed.status).toBe("failed");
    expect(failed.failureCode).toBe("ffmpeg_error");
    expect(failed.fieldValues.get("name")).toBe("Noam");
    expect(failed.pending).toBeNull();
  });
});
