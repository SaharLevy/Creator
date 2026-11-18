import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { characterConsent } from "@creator/shared";
import { jest } from "@jest/globals";
import { Types } from "mongoose";
import type { FinalizeJob, RendersJob } from "../../src/config/queues.js";
import { fund } from "../setup/credits.js";
import { useMongo } from "../setup/mongo.js";

/**
 * Whose fault a failed ffprobe is. ffprobe that never started or was killed
 * is ours and the collect is retried; ffprobe that ran and rejected the file
 * means the vendor's output is bad. `probe.js` is mocked so a test can throw
 * the exact error `execFile` would. The mock has to be installed before the
 * modules that import it load, so they are imported below it, not at the top.
 */
let probeFailure: Error | null = null;

jest.unstable_mockModule("../../src/media/probe.js", () => ({
  probeDimensions: async () => {
    if (probeFailure) throw probeFailure;
    return { width: 400, height: 200 };
  },
  probeDuration: async () => 3,
}));

const { Repo: AssetRepo } = await import("../../src/assets/repo.js");
const { Manager: CharacterManager } = await import("../../src/characters/manager.js");
const { Repo: CharacterRepo } = await import("../../src/characters/repo.js");
const { setQueuesForTest } = await import("../../src/config/queues.js");
const { Manager } = await import("../../src/renderJobs/manager.js");
const { Repo: JobRepo } = await import("../../src/renderJobs/repo.js");
const { Repo: StepRepo } = await import("../../src/renderSteps/repo.js");
const { DiskStorage } = await import("../../src/storage/disk.js");
const { setStorage } = await import("../../src/storage/index.js");
const { FakeProvider } = await import("../../src/video/fake.js");
const { setProvider } = await import("../../src/video/index.js");

useMongo();

let dir: string;
const rendersQ: RendersJob[] = [];
const finalizeQ: FinalizeJob[] = [];
const userId = new Types.ObjectId();

beforeEach(() => fund(userId));

/** The error `execFile` gives when the process exited, never started, or was killed. */
function execError(fields: { code: string | number | null; signal: string | null }): Error {
  return Object.assign(new Error("Command failed: ffprobe"), fields);
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "creator-probe-"));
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
  probeFailure = null;
  rmSync(join(dir, "storage"), { recursive: true, force: true });
  setStorage(new DiskStorage(join(dir, "storage")));
  const fake = new FakeProvider();
  fake.sheetUrl = pathToFileURL(join(dir, "sheet.png")).href;
  setProvider(fake);
  rendersQ.length = 0;
  finalizeQ.length = 0;
  setQueuesForTest({
    renders: { add: async (_n, payload) => rendersQ.push(payload) },
    finalize: { add: async (_n, payload) => finalizeQ.push(payload) },
    reExport: { add: async () => undefined },
  });
  jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(() => {
  setProvider(null);
  setStorage(null);
  setQueuesForTest(null);
  rmSync(dir, { recursive: true, force: true });
});

/** A new character whose sheet step is submitted and ready to be collected. */
async function submittedSheet() {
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
  rendersQ.length = 0;
  const [step] = await StepRepo.listByJob(job._id);
  if (!step) throw new Error("no step");
  return { character, job, step };
}

describe("ffprobe failing on a delivered sheet", () => {
  it.each([
    ["never started (ENOENT)", execError({ code: "ENOENT", signal: null })],
    ["ran out of file handles (EMFILE)", execError({ code: "EMFILE", signal: null })],
    ["was killed", execError({ code: null, signal: "SIGKILL" })],
  ])("retries the collect when ffprobe %s, instead of blaming the vendor", async (_, failure) => {
    const { character, job, step } = await submittedSheet();
    probeFailure = failure;

    await Manager.collectStep(step._id);

    const released = await StepRepo.findById(step._id);
    expect(released.status).toBe("submitted");
    expect(released.collectFailures).toBe(1);
    expect((await JobRepo.findById(job._id)).status).toBe("processing");

    probeFailure = null;
    await Manager.collectStep(step._id);
    expect((await CharacterRepo.findById(character._id, userId)).status).toBe("ready");
  });

  it("fails at once as vendor_failed when ffprobe ran and rejected the file", async () => {
    const { job, step } = await submittedSheet();
    probeFailure = execError({ code: 1, signal: null });

    await Manager.collectStep(step._id);

    const collected = await StepRepo.findById(step._id);
    expect(collected.status).toBe("failed");
    expect(collected.collectFailures).toBe(0);
    expect((await JobRepo.findById(job._id)).failureCode).toBe("vendor_failed");
  });
});
