/**
 * Twenty users render the Santa template at once, through the real stack:
 * the HTTP API, Redis and BullMQ, the Mongo replica set, FFmpeg and disk
 * storage. Only the vendor is faked, so it costs nothing. No webhook can
 * reach a dev machine, so every result also comes through the reconciler.
 *
 *   docker compose -f docker-compose.yml -f docker-compose.dry-run.yml up -d
 *   npm run dry-run -w server
 *
 * Users are created in Mongo with a signed session rather than through
 * `/register`: its limiter allows ten per IP per fifteen minutes. Everything
 * after that is HTTP. Renders its own `dry-run-santa` template, a draft so
 * the client never lists it, seeded on first run; a dev database's own
 * templates may predate the current schema.
 * Exits 1 if any check fails.
 */
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { characterConsent } from "@creator/shared";
import { Queue } from "bullmq";
import mongoose, { type Types } from "mongoose";
import { queueNameSchema } from "../src/config/queues.js";
import { LedgerEntry } from "../src/creditLedger/model.js";
import { probeDuration } from "../src/media/probe.js";
import { Project } from "../src/projects/model.js";
import { RenderJob } from "../src/renderJobs/model.js";
import { DiskStorage } from "../src/storage/disk.js";
import { Manager as TemplateManager } from "../src/templates/manager.js";
import { Template } from "../src/templates/model.js";
import type { AuthoredTemplate } from "../src/templates/types.js";
import { User } from "../src/users/model.js";
import { SESSION_COOKIE, signSession } from "../src/utils/auth.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = resolve(HERE, "fixtures");
const API = process.env.DRY_RUN_API ?? "http://localhost:4000/api";
const MONGO_URL = process.env.DRY_RUN_MONGO_URL ?? "mongodb://[::1]:27017/creator?directConnection=true";
const REDIS_URL = process.env.DRY_RUN_REDIS_URL ?? "redis://localhost:6379";
const USERS = 20;
const POLL_MS = 10_000;
const TIMEOUT_MS = 30 * 60_000;
const PHOTOS = ["chatGPT-Noam1.png", "chatGPT-Noam2.jpeg", "chatGPT-Noam3.jpeg"];
const storage = new DiskStorage(resolve(HERE, "..", process.env.STORAGE_DISK_ROOT || ".storage"));
const failures: string[] = [];

function check(ok: boolean, what: string): void {
  if (!ok) failures.push(what);
}

async function call<T>(cookie: string, method: string, path: string, body?: unknown): Promise<T> {
  const json = body === undefined ? {} : { headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) };
  const res = await fetch(`${API}${path}`, { method, headers: { cookie }, ...json });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

async function until<T>(what: string, read: () => Promise<T | null>): Promise<T> {
  const deadline = Date.now() + TIMEOUT_MS;
  for (;;) {
    const value = await read();
    if (value !== null) return value;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

/** Source file and prompt are rewritten every run, so a wiped `.storage` or a changed edit.txt can't go stale. */
async function santa() {
  const editTxt = await readFile(resolve(HERE, "../../studio/ideas/santa-fireplace-oops/edit.txt"), "utf8");
  const prompt = ["face", "front", "side", "back"].reduce((p, view, i) => p.replace(new RegExp(`\\bImage ${i + 1}\\b`, "g"), `{{${view}:0}}`), editTxt);
  await storage.putFile("templates/dry-run-santa/source.mp4", resolve(FIXTURES, "santa-source.mp4"), "video/mp4");
  const pipeline: AuthoredTemplate["pipeline"] = [
    { type: "edit", promptTemplate: prompt },
    { type: "ffmpeg", overlayDefaults: { lineFields: ["name"], font: "playfair", color: "#F5E6C8", position: "lower-third", showAt: 12 } },
  ];
  const found = await Template.findOneAndUpdate({ slug: "dry-run-santa" }, { pipeline }, { returnDocument: "after" });
  if (found) return found;
  return TemplateManager.create({
    slug: "dry-run-santa", title: "Dry Run Santa", version: 1, occasions: ["christmas"],
    sourceVideoKey: "templates/dry-run-santa/source.mp4", previewKey: "templates/dry-run-santa/preview.mp4", posterKey: "templates/dry-run-santa/poster.jpg",
    status: "draft", durationSeconds: 15, resolution: "720p", aspectRatio: "9:16", seed: 20260910, audio: true,
    fieldSchema: [{ key: "name", label: "Your name", kind: "overlay", inputType: "text", maxLength: 40, required: true }],
    pipeline,
  });
}

/** One user up to a project ready to render: credits, three photos, a character whose sheet came back. */
async function prepare(i: number, templateId: string, runId: number) {
  const user = await User.create({ email: `dry-${runId}-${i}@test.invalid`, passwordHash: "unused" });
  const cookie = `${SESSION_COOKIE}=${await signSession(user._id)}`;
  await call(cookie, "POST", "/credits/dev-grant");
  const assetIds: string[] = [];
  for (const file of PHOTOS) {
    const contentType = file.endsWith(".png") ? "image/png" : "image/jpeg";
    const up = await call<{ assetId: string; uploadUrl: string }>(cookie, "POST", "/assets/upload-url", { contentType });
    const put = await fetch(up.uploadUrl, { method: "PUT", headers: { "content-type": contentType }, body: await readFile(resolve(FIXTURES, file)) });
    if (!put.ok) throw new Error(`upload ${file}: ${put.status}`);
    await call(cookie, "POST", `/assets/${up.assetId}/confirm`);
    assetIds.push(up.assetId);
  }
  const character = await call<{ _id: string }>(cookie, "POST", "/characters", { label: `User ${i}`, assetIds, consentVersion: characterConsent.version });
  await until(`user ${i}'s sheet`, async () => {
    const list = await call<Array<{ _id: string; status: string }>>(cookie, "GET", "/characters");
    const status = list.find((c) => c._id === character._id)?.status;
    if (status === "failed" || status === "rejected") throw new Error(`user ${i}'s character ${status}`);
    return status === "ready" ? true : null;
  });
  const project = await call<{ _id: string }>(cookie, "POST", "/projects", { templateId, characterIds: [character._id], fieldValues: { name: `User ${i}` } });
  return { i, userId: user._id as Types.ObjectId, cookie, projectId: project._id };
}

/**
 * Every server and worker container must run the fake, or this run is 40
 * paid calls; and disk storage, or the script reads files the stack wrote
 * to R2.
 */
async function assertFreeStack(): Promise<void> {
  if (process.env.S3_BUCKET) throw new Error("S3_BUCKET is set; the dry run reads disk storage only");
  const run = promisify(execFile);
  const { stdout: ids } = await run("docker", ["compose", "ps", "-q", "server", "worker"]);
  const containers = ids.split(/\s+/).filter(Boolean);
  if (containers.length === 0) throw new Error("server and worker are not running");
  for (const id of containers) {
    const { stdout } = await run("docker", ["exec", id, "printenv", "VIDEO_PROVIDER"]).catch(() => ({ stdout: "" }));
    if (stdout.trim() !== "fake") {
      throw new Error(`container ${id.slice(0, 12)} has VIDEO_PROVIDER "${stdout.trim()}", not fake. Start with -f docker-compose.dry-run.yml.`);
    }
  }
}

async function main(): Promise<void> {
  await assertFreeStack();
  process.env.VIDEO_PROVIDER = "fake";
  await mongoose.connect(MONGO_URL);
  const template = await santa();
  const runId = Date.now();
  const started = Date.now();
  const elapsed = () => `${Math.round((Date.now() - started) / 1000)}s`;

  console.log(`preparing ${USERS} users (sheets come back through the reconciler, ~2-3 min)`);
  const users = await Promise.all(Array.from({ length: USERS }, (_, i) => prepare(i, String(template._id), runId)));
  console.log(`${elapsed()}: ${USERS} characters ready; firing ${USERS} renders at once`);
  await Promise.all(users.map((u) => call(u.cookie, "POST", `/projects/${u.projectId}/render`, {})));

  await until("the renders", async () => {
    const projects = await Promise.all(users.map((u) => call<{ status: string }>(u.cookie, "GET", `/projects/${u.projectId}`)));
    const open = projects.filter((p) => p.status === "rendering").length;
    console.log(`${elapsed()}: ${USERS - open}/${USERS} renders finished`);
    return open === 0 ? true : null;
  });

  for (const u of users) {
    const project = await Project.findById(u.projectId).orFail();
    check(project.status === "complete", `user ${u.i}: project ${project.status} ${project.failureCode ?? ""}`);
    for (const key of [project.exportKey, project.posterKey]) {
      check(!!key && (await storage.exists(key)), `user ${u.i}: missing file ${key}`);
    }
    if (project.exportKey && (await storage.exists(project.exportKey))) {
      const seconds = await probeDuration(storage.pathOf(project.exportKey));
      check(Math.abs(seconds - template.durationSeconds) <= 0.05, `user ${u.i}: export is ${seconds}s`);
    }
    const job = await RenderJob.findOne({ projectId: u.projectId, kind: "render" }).orFail();
    const rows = await LedgerEntry.find({ userId: u.userId });
    const renders = rows.filter((r) => r.reason === "render");
    check(renders.length === 1 && renders[0]?.delta === -template.costCredits && String(renders[0]?.jobId) === String(job._id), `user ${u.i}: render charges ${JSON.stringify(renders.map((r) => r.delta))}`);
    check(rows.filter((r) => r.reason === "sheet").length === 1, `user ${u.i}: sheet charge count`);
    check(!rows.some((r) => r.reason === "refund"), `user ${u.i}: refunded`);
    const user = await User.findById(u.userId).orFail();
    const sum = rows.reduce((s, r) => s + r.delta, 0);
    check(user.creditBalance === sum, `user ${u.i}: balance ${user.creditBalance}, ledger sums to ${sum}`);
  }

  /** Duplicate entries are expected (config/queues.ts), so a straggler gets two reconciler ticks to drain. */
  const queues = queueNameSchema.options.map((name) => new Queue(name, { connection: { url: REDIS_URL } }));
  const busy = async () => {
    const counts = await Promise.all(queues.map((q) => q.getJobCounts("waiting", "active", "delayed", "prioritized")));
    return queues.flatMap((q, n) => (Object.values(counts[n] ?? {}).some((c) => c > 0) ? [`${q.name} ${JSON.stringify(counts[n])}`] : []));
  };
  let left = await busy();
  for (let tries = 0; left.length > 0 && tries < 12; tries += 1) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    left = await busy();
  }
  check(left.length === 0, `queues not empty: ${left.join(", ")}`);
  await Promise.all(queues.map((q) => q.close()));

  await mongoose.disconnect();
  console.log(`\n${elapsed()} total`);
  if (failures.length > 0) {
    console.error(`FAILED (${failures.length}):\n  ${failures.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`PASS: ${USERS}/${USERS} complete, exports ${template.durationSeconds}s, one charge each, queues empty`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
