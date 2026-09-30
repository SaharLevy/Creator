import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { characterConsent } from "@creator/shared";
import { Types } from "mongoose";
import { Repo as AssetRepo } from "../../src/assets/repo.js";
import { Manager as CharacterManager } from "../../src/characters/manager.js";
import { Character } from "../../src/characters/model.js";
import { Repo as CharacterRepo } from "../../src/characters/repo.js";
import { type FinalizeJob, type RendersJob, setQueuesForTest } from "../../src/config/queues.js";
import { sheetStorageKeys } from "../../src/media/sheetSplit.js";
import { Manager } from "../../src/renderJobs/manager.js";
import { RenderJob } from "../../src/renderJobs/model.js";
import { Repo as JobRepo } from "../../src/renderJobs/repo.js";
import { RenderStep } from "../../src/renderSteps/model.js";
import { Repo as StepRepo } from "../../src/renderSteps/repo.js";
import { DiskStorage } from "../../src/storage/disk.js";
import { setStorage } from "../../src/storage/index.js";
import { FakeProvider } from "../../src/video/fake.js";
import { setProvider } from "../../src/video/index.js";
import { useMongo } from "../setup/mongo.js";

/**
 * Duplicate deliveries and the reconciler, on sheet jobs: the shortest job
 * that has a paid submit and a collect. The fake vendor, a temp-folder
 * storage, array queues, in-memory Mongo, and a real FFmpeg sheet fixture
 * for the one test that collects.
 */
useMongo();

const MINUTE = 60 * 1000;

let dir: string;
let storage: DiskStorage;
let fake: FakeProvider;
const rendersQ: RendersJob[] = [];
const finalizeQ: FinalizeJob[] = [];
const userId = new Types.ObjectId();

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "creator-reconcile-"));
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
  rmSync(join(dir, "storage"), { recursive: true, force: true });
  storage = new DiskStorage(join(dir, "storage"));
  setStorage(storage);
  fake = new FakeProvider();
  fake.sheetUrl = pathToFileURL(join(dir, "sheet.png")).href;
  setProvider(fake);
  rendersQ.length = 0;
  finalizeQ.length = 0;
  setQueuesForTest(
    { add: async (_n, payload) => rendersQ.push(payload) },
    { add: async (_n, payload) => finalizeQ.push(payload) }
  );
});

afterAll(() => {
  setProvider(null);
  setStorage(null);
  setQueuesForTest(null, null);
  rmSync(dir, { recursive: true, force: true });
});

async function makePhotos(): Promise<Types.ObjectId[]> {
  const ids: Types.ObjectId[] = [];
  for (let i = 0; i < 3; i += 1) {
    const asset = await AssetRepo.create({
      userId,
      storageKey: `uploads/${userId}/p${i}.jpg`,
      kind: "face",
    });
    await AssetRepo.setModeration(asset._id, "ok");
    ids.push(asset._id);
  }
  return ids;
}

/** A new character and its queued sheet job, with the queue entry taken off. */
async function queuedSheetJob() {
  const { character, job } = await CharacterManager.create(userId, {
    label: "Me",
    assetIds: await makePhotos(),
    consentVersion: characterConsent.version,
  });
  rendersQ.length = 0;
  const [step] = await StepRepo.listByJob(job._id);
  if (step === undefined) throw new Error("no step");
  return { character, job, step };
}

/** Sets a job's createdAt, which Mongoose treats as immutable. */
async function ageJob(jobId: Types.ObjectId, ms: number, now: Date): Promise<void> {
  await RenderJob.updateOne(
    { _id: jobId },
    { createdAt: new Date(now.getTime() - ms) },
    { timestamps: false, overwriteImmutable: true }
  );
}

describe("duplicate deliveries", () => {
  it("submits to the vendor once when runNextStep runs twice at the same time", async () => {
    const { job, step } = await queuedSheetJob();
    await Promise.all([Manager.runNextStep(job._id), Manager.runNextStep(job._id)]);
    expect(fake.submitted).toHaveLength(1);
    expect((await StepRepo.findById(step._id)).status).toBe("submitted");
  });

  it("lands a regenerated sheet on the job's generation when collected twice at once", async () => {
    const { character } = await queuedSheetJob();
    await CharacterRepo.setSheet(
      character._id,
      sheetStorageKeys(character._id.toString(), 1).panels,
      1
    );
    const job = await CharacterManager.regenerateSheet(character._id, userId);
    expect(job.inputs.sheetGeneration).toBe(2);
    await Manager.runNextStep(job._id);
    rendersQ.length = 0;
    const [step] = await StepRepo.listByJob(job._id);
    if (step === undefined) throw new Error("no step");

    await Promise.all([Manager.collectStep(step._id), Manager.collectStep(step._id)]);

    const after = await CharacterRepo.findById(character._id, userId);
    expect(after.generation).toBe(2);
    expect(after.status).toBe("ready");
    expect(after.sheetKeys).toEqual(sheetStorageKeys(character._id.toString(), 2).panels);
    const collected = await StepRepo.findById(step._id);
    expect(collected.status).toBe("completed");
    expect(rendersQ).toHaveLength(1);
  });
});

describe("reconcile", () => {
  it("fails a step abandoned mid-submit as stalled and never submits it again", async () => {
    const now = new Date();
    const { job, step, character } = await queuedSheetJob();
    await StepRepo.claimForSubmit(step._id);
    await RenderStep.updateOne(
      { _id: step._id },
      { claimedAt: new Date(now.getTime() - 6 * MINUTE) }
    );

    expect(await Manager.reconcile(now)).toMatchObject({ stalled: 1 });
    expect((await StepRepo.findById(step._id)).status).toBe("failed");
    const failed = await JobRepo.findById(job._id);
    expect(failed.status).toBe("failed");
    expect(failed.failureCode).toBe("stalled");
    expect((await Character.findById(character._id))?.status).toBe("failed");

    await Manager.runNextStep(job._id);
    expect(fake.submitted).toHaveLength(0);
  });

  it("releases a step abandoned mid-collect back to submitted", async () => {
    const now = new Date();
    const { job, step } = await queuedSheetJob();
    await Manager.runNextStep(job._id);
    await StepRepo.claimForCollect(step._id);
    await RenderStep.updateOne(
      { _id: step._id },
      { claimedAt: new Date(now.getTime() - 11 * MINUTE) }
    );

    expect(await Manager.reconcile(now)).toMatchObject({ released: 1, stalled: 0 });
    expect((await StepRepo.findById(step._id)).status).toBe("submitted");
    expect((await JobRepo.findById(job._id)).status).toBe("processing");
  });

  it("enqueues a job again when its queued first step lost its queue entry", async () => {
    const now = new Date();
    const { job } = await queuedSheetJob();
    await ageJob(job._id, 6 * MINUTE, now);

    expect(await Manager.reconcile(now)).toMatchObject({ requeued: 1, stalled: 0 });
    expect(rendersQ).toEqual([{ jobId: job._id.toString() }]);
    expect((await JobRepo.findById(job._id)).status).toBe("queued");
  });

  it("never fails a queued step for waiting; after downtime it is enqueued again", async () => {
    const now = new Date();
    const { job, step } = await queuedSheetJob();
    await ageJob(job._id, 31 * MINUTE, now);

    expect(await Manager.reconcile(now)).toMatchObject({ requeued: 1, stalled: 0 });
    expect(rendersQ).toEqual([{ jobId: job._id.toString() }]);
    expect((await JobRepo.findById(job._id)).status).toBe("queued");
    expect((await StepRepo.findById(step._id)).status).toBe("queued");
  });

  it("completes a job whose steps all finished while its queue entry was lost", async () => {
    const now = new Date();
    const { job, step } = await queuedSheetJob();
    await Manager.runNextStep(job._id);
    await StepRepo.claimForCollect(step._id);
    await StepRepo.markCompleted(step._id, { artifactKey: "k" });
    await RenderStep.updateOne(
      { _id: step._id },
      { finishedAt: new Date(now.getTime() - 40 * MINUTE) }
    );
    await ageJob(job._id, 45 * MINUTE, now);

    expect(await Manager.reconcile(now)).toMatchObject({ requeued: 1, stalled: 0 });
    await Manager.runNextStep(new Types.ObjectId(rendersQ[0]?.jobId));
    expect((await JobRepo.findById(job._id)).status).toBe("completed");
  });

  it("asks the vendor before timing out, and collects a render that already finished", async () => {
    const now = new Date();
    const { job, step } = await queuedSheetJob();
    await Manager.runNextStep(job._id);
    await RenderStep.updateOne(
      { _id: step._id },
      { submittedAt: new Date(now.getTime() - 25 * MINUTE) }
    );

    expect(await Manager.reconcile(now)).toMatchObject({ polled: 1, timedOut: 0 });
    expect(finalizeQ).toEqual([{ stepId: step._id.toString() }]);
    expect((await StepRepo.findById(step._id)).status).toBe("submitted");
    expect((await JobRepo.findById(job._id)).status).toBe("processing");
  });

  it("times out a render the vendor still reports as running", async () => {
    const now = new Date();
    const { job, step } = await queuedSheetJob();
    await Manager.runNextStep(job._id);
    await RenderStep.updateOne(
      { _id: step._id },
      { submittedAt: new Date(now.getTime() - 25 * MINUTE) }
    );
    fake.pendingCalls = 1;

    expect(await Manager.reconcile(now)).toMatchObject({ polled: 0, timedOut: 1 });
    expect((await StepRepo.findById(step._id)).status).toBe("failed");
    expect((await JobRepo.findById(job._id)).failureCode).toBe("vendor_timeout");
  });

  it("gives a render it can't get a status for until the longer queue limit", async () => {
    const now = new Date();
    const { job, step } = await queuedSheetJob();
    await Manager.runNextStep(job._id);
    await RenderStep.updateOne(
      { _id: step._id },
      { submittedAt: new Date(now.getTime() - 25 * MINUTE) }
    );
    fake.unreachableCalls = 1;
    expect(await Manager.reconcile(now)).toMatchObject({ polled: 0, timedOut: 0 });
    expect((await StepRepo.findById(step._id)).status).toBe("submitted");

    await RenderStep.updateOne(
      { _id: step._id },
      { submittedAt: new Date(now.getTime() - 61 * MINUTE) }
    );
    fake.unreachableCalls = 1;
    expect(await Manager.reconcile(now)).toMatchObject({ timedOut: 1 });
    expect((await JobRepo.findById(job._id)).failureCode).toBe("vendor_timeout");
  });

  it("releases a collect when the vendor status can't be read, instead of failing it", async () => {
    const { job, step } = await queuedSheetJob();
    await Manager.runNextStep(job._id);
    fake.unreachableCalls = 1;

    await Manager.collectStep(step._id);
    expect((await StepRepo.findById(step._id)).status).toBe("submitted");
    expect((await JobRepo.findById(job._id)).status).toBe("processing");
  });

  it("fails a job created without steps as stalled", async () => {
    const now = new Date();
    const character = await CharacterRepo.create({
      userId,
      label: "Me",
      assetIds: await makePhotos(),
      consent: { ...characterConsent, acceptedAt: new Date() },
    });
    const job = await JobRepo.create({
      kind: "sheet",
      projectId: null,
      characterId: character._id,
      userId,
      provider: "fake",
      inputs: { sourceVideoKey: null, characters: [], photoKeys: [], sheetGeneration: 1 },
    });
    await ageJob(job._id, 6 * MINUTE, now);

    expect(await Manager.reconcile(now)).toMatchObject({ stalled: 1 });
    const failed = await JobRepo.findById(job._id);
    expect(failed.status).toBe("failed");
    expect(failed.failureCode).toBe("stalled");
  });
});
