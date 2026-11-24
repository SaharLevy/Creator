/**
 * The pipeline against the REAL vendor, with nothing else real: Mongo in
 * memory, disk storage under server/.storage, no Redis (the two queues are
 * drained inline and the vendor is polled the way the reconciler would).
 * Costs about $2.25 — one sheet and one 15s render at 720p prime.
 *
 *   npm run smoke -w server
 *
 * Seeds the Santa template from studio/ideas/santa-fireplace-oops, makes a
 * character from the Noam photos in scripts/fixtures, renders, and prints
 * where the export landed.
 */
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { characterConsent } from "@creator/shared";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose, { Types } from "mongoose";
import { Repo as AssetRepo } from "../src/assets/repo.js";
import { Manager as CharacterManager } from "../src/characters/manager.js";
import { Repo as CharacterRepo } from "../src/characters/repo.js";
import { type FinalizeJob, type RendersJob, setQueuesForTest } from "../src/config/queues.js";
import { Manager as ProjectManager } from "../src/projects/manager.js";
import { Repo as ProjectRepo } from "../src/projects/repo.js";
import { Manager as RenderJobManager } from "../src/renderJobs/manager.js";
import { Repo as JobRepo } from "../src/renderJobs/repo.js";
import { Repo as StepRepo } from "../src/renderSteps/repo.js";
import { DiskStorage } from "../src/storage/disk.js";
import { setStorage } from "../src/storage/index.js";
import { Repo as TemplateRepo } from "../src/templates/repo.js";
import { User } from "../src/users/model.js";
import { toIdString } from "../src/utils/ids.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..", "..");
const FIXTURES = resolve(HERE, "fixtures");
const STORAGE_ROOT = resolve(HERE, "..", ".storage");
const POLL_MS = 15_000;

const rendersQ: RendersJob[] = [];
const finalizeQ: FinalizeJob[] = [];

/**
 * The spike's edit.txt is written with literal Image numbers for one
 * character. The template form uses placeholders so the builder can number
 * them; this is the one-time conversion for the Santa prompt.
 */
function toTemplate(editTxt: string): string {
  return editTxt
    .replace(/\bImage 1\b/g, "{{face:0}}")
    .replace(/\bImage 2\b/g, "{{front:0}}")
    .replace(/\bImage 3\b/g, "{{side:0}}")
    .replace(/\bImage 4\b/g, "{{back:0}}");
}

async function untilJobDone(jobId: Types.ObjectId): Promise<void> {
  for (;;) {
    while (rendersQ.length > 0) {
      const r = rendersQ.shift() as RendersJob;
      await RenderJobManager.runNextStep(new Types.ObjectId(r.jobId));
    }
    while (finalizeQ.length > 0) {
      const f = finalizeQ.shift() as FinalizeJob;
      await RenderJobManager.collectStep(new Types.ObjectId(f.stepId));
    }
    const job = await JobRepo.findById(jobId);
    if (job.status !== "queued" && job.status !== "processing") return;

    const steps = await StepRepo.listByJob(jobId);
    const waiting = steps.find((s) => s.status === "submitted");
    if (waiting !== undefined) {
      console.log(`  waiting on vendor (${waiting.type}, ${waiting.vendorRequestId}) …`);
      await new Promise((r) => setTimeout(r, POLL_MS));
      finalizeQ.push({ stepId: toIdString(waiting._id) });
    } else if (rendersQ.length === 0 && finalizeQ.length === 0) {
      throw new Error(`Job ${jobId} is ${job.status} with nothing queued — stuck`);
    }
  }
}

async function main(): Promise<void> {
  if (!process.env.VENDOR_API_KEY) throw new Error("VENDOR_API_KEY is not set (put it in .env)");
  process.env.VIDEO_PROVIDER = "fal-wan";

  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
  const storage = new DiskStorage(STORAGE_ROOT);
  setStorage(storage);
  setQueuesForTest({ renders: { add: async (_n, d) => rendersQ.push(d) }, finalize: { add: async (_n, d) => finalizeQ.push(d) }, reExport: { add: async () => undefined } });
  const { _id: userId } = await User.create({
    email: "smoke@test.invalid",
    passwordHash: "unused",
    creditBalance: 100,
  });

  console.log("1. template");
  const editTxt = await readFile(resolve(ROOT, "studio/ideas/santa-fireplace-oops/edit.txt"), "utf8");
  await storage.putFile("templates/santa/source.mp4", resolve(FIXTURES, "santa-source.mp4"), "video/mp4");
  const template = await TemplateRepo.create({
    slug: "santa-fireplace-oops",
    title: "Santa Fireplace Oops",
    version: 1,
    occasions: ["christmas"],
    sourceVideoKey: "templates/santa/source.mp4",
    previewKey: "templates/santa/preview.mp4",
    posterKey: "templates/santa/poster.jpg",
    status: "live",
    costCredits: 10,
    durationSeconds: 15,
    resolution: "720p",
    aspectRatio: "9:16",
    seed: 20260910,
    audio: true,
    fieldSchema: [
      { key: "name", label: "Your name", kind: "overlay", inputType: "text", maxLength: 40, required: true },
      { key: "date", label: "Date", kind: "overlay", inputType: "text", maxLength: 40, required: false },
    ],
    pipeline: [
      { type: "edit", promptTemplate: toTemplate(editTxt) },
      { type: "ffmpeg", overlayDefaults: { lineFields: ["name", "date"], font: "playfair", color: "#F5E6C8", position: "lower-third", showAt: 12 } },
    ],
  });

  console.log("2. photos + character (sheet job, ~$0.14)");
  const photos = ["chatGPT-Noam1.png", "chatGPT-Noam2.jpeg", "chatGPT-Noam3.jpeg"];
  const assetIds: Types.ObjectId[] = [];
  for (const file of photos) {
    const key = `uploads/${userId}/${file}`;
    await storage.putFile(key, resolve(FIXTURES, file), file.endsWith(".png") ? "image/png" : "image/jpeg");
    const asset = await AssetRepo.create({ userId, storageKey: key });
    await AssetRepo.setModeration(asset._id, "ok");
    assetIds.push(asset._id);
  }
  const { character, job: sheetJob } = await CharacterManager.create(userId, {
    label: "Noam",
    assetIds,
    consentVersion: characterConsent.version,
  });
  await untilJobDone(sheetJob._id);
  const ready = await CharacterRepo.findById(character._id, userId);
  console.log(`  character ${ready?.status}, panels: ${ready?.sheetKeys.join(", ")}`);
  if (ready?.status !== "ready") throw new Error("sheet failed; see job.failureDetail");

  console.log("3. project + render (~$2.10)");
  const project = await ProjectManager.create(userId, {
    templateId: template._id,
    characterIds: [character._id],
    fieldValues: { name: "Noam", date: "Christmas 2026" },
  });
  const renderJob = await ProjectManager.requestRender(project._id, userId);
  await untilJobDone(renderJob._id);

  const done = await ProjectRepo.findById(project._id, userId);
  const job = await JobRepo.findById(renderJob._id);
  const steps = await StepRepo.listByJob(renderJob._id);
  console.log("");
  console.log(`project:  ${done?.status}${done?.failureCode ? ` (${done.failureCode})` : ""}`);
  console.log(`job:      ${job?.status}, billable units ${job?.billableUnits ?? "n/a"}`);
  for (const s of steps) console.log(`  step ${s.stepIndex} ${s.type}: ${s.status}${s.error ? ` — ${s.error}` : ""}`);
  const edit = steps.find((s) => s.type === "edit");
  console.log(`actual_prompt: ${edit?.actualPrompt ? "returned (stored on the step)" : "not returned"}`);
  if (done?.exportKey) console.log(`export:   ${storage.pathOf(done.exportKey)}`);
  if (done?.posterKey) console.log(`poster:   ${storage.pathOf(done.posterKey)}`);
  console.log(`share:    /s/${done?.shareSlug}`);

  await mongoose.disconnect();
  await mongo.stop();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
