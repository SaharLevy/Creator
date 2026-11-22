import { availableParallelism } from "node:os";
import { type Job, Worker } from "bullmq";
import { Manager as CharacterManager } from "./characters/manager.js";
import { connectDB } from "./config/db.js";
import {
  type FinalizeJob,
  queueNameSchema,
  type RendersJob,
  redisConnection,
} from "./config/queues.js";
import { Manager as LedgerManager } from "./creditLedger/manager.js";
import { Manager as ProjectManager } from "./projects/manager.js";
import { Manager as RenderJobManager } from "./renderJobs/manager.js";
import type { ReconcileResult } from "./renderJobs/types.js";
import { messageOf } from "./utils/messageOf.js";
import { objectId } from "./utils/validators.js";

/**
 * Queue entrypoint. Three workers on three queues: `renders` submits paid
 * vendor calls and is capped at VENDOR_MAX_CONCURRENCY (an env var — it is
 * how throughput gets bought); `finalize` runs FFmpeg; `reexport` is the
 * free text redraw, the same collect as `finalize` on a couple of slots of
 * its own. The two FFmpeg pools share the cores between them, so a redraw
 * gets CPU rather than only a queue slot. A reconciler tick sweeps for
 * steps the webhook never reported (also how a dev machine with no public
 * URL gets its results), work orphaned by a failed write or a lost queue
 * entry, and characters past their retention window.
 */
const RECONCILE_EVERY_MS = 60 * 1000;
const REEXPORT_CONCURRENCY = 2;

await connectDB();
const connection = redisConnection();

const vendorConcurrency = Number(process.env.VENDOR_MAX_CONCURRENCY ?? 2);
const finalizeConcurrency = Math.max(1, availableParallelism() - REEXPORT_CONCURRENCY);

const renders = new Worker<RendersJob>(
  queueNameSchema.enum.renders,
  async (job) => {
    await RenderJobManager.runNextStep(objectId.parse(job.data.jobId));
  },
  { connection, concurrency: vendorConcurrency }
);

/** `finalize` and `reexport` do the same work; only their slots differ. */
async function collect(job: Job<FinalizeJob>): Promise<void> {
  await RenderJobManager.collectStep(objectId.parse(job.data.stepId));
}

const finalize = new Worker<FinalizeJob>(queueNameSchema.enum.finalize, collect, {
  connection,
  concurrency: finalizeConcurrency,
});

const reExport = new Worker<FinalizeJob>(queueNameSchema.enum.reexport, collect, {
  connection,
  concurrency: REEXPORT_CONCURRENCY,
});

for (const w of [renders, finalize, reExport]) {
  w.on("failed", (job, err) => console.error(`[${w.name}] job ${job?.id} failed: ${err.message}`));
  w.on("error", (err) => console.error(`[${w.name}] ${err.message}`));
}

/**
 * One tick, every sweep. Each only touches records older than its own
 * cutoff and is safe to run twice. A tick that comes while the last one is
 * still running is skipped, so a slow vendor doesn't get asked twice. One
 * sweep failing doesn't stop the others; one that found nothing logs nothing.
 */
async function sweep(): Promise<void> {
  const sweeps: Array<[string, () => Promise<number | ReconcileResult>]> = [
    ["jobs", () => RenderJobManager.reconcile()],
    ["orphanCharacters", () => CharacterManager.failOrphans()],
    ["orphanProjects", () => ProjectManager.failOrphans()],
    ["purged", () => CharacterManager.purgeDeleted()],
    ["refunds", () => LedgerManager.settle()],
  ];
  for (const [name, run] of sweeps) {
    try {
      const outcome = await run();
      const counts = typeof outcome === "number" ? [outcome] : Object.values(outcome);
      if (counts.some((n) => n > 0)) console.log(`[reconcile] ${name} ${JSON.stringify(outcome)}`);
    } catch (err) {
      console.error(`[reconcile] ${name}: ${messageOf(err)}`);
    }
  }
}

let sweeping = false;
const reconciler = setInterval(() => {
  if (sweeping) return;
  sweeping = true;
  void sweep().finally(() => {
    sweeping = false;
  });
}, RECONCILE_EVERY_MS);

console.log(
  `Worker up: renders x${vendorConcurrency}, finalize x${finalizeConcurrency}, reexport x${REEXPORT_CONCURRENCY}`
);

async function shutdown(): Promise<void> {
  clearInterval(reconciler);
  await Promise.all([renders.close(), finalize.close(), reExport.close()]);
  await connection.quit();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
