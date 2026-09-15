import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Repo as CharacterRepo } from "../characters/repo.js";
import type { CharacterDoc } from "../characters/types.js";
import { enqueueFinalize, enqueueRender } from "../config/queues.js";
import { posterFrame, renderExport } from "../media/overlay.js";
import { probeDuration } from "../media/probe.js";
import { SHEET_PANELS, splitSheet } from "../media/sheetSplit.js";
import { Repo as ProjectRepo } from "../projects/repo.js";
import type { ProjectDoc } from "../projects/types.js";
import { Repo as StepRepo } from "../renderSteps/repo.js";
import type { RenderStepDoc } from "../renderSteps/types.js";
import { getStorage } from "../storage/index.js";
import { downloadToFile } from "../utils/download.js";
import { getProvider } from "../video/index.js";
import type { WebhookEvent } from "../video/provider.js";
import { buildEditPrompt } from "./prompt.js";
import { Repo } from "./repo.js";
import type { FailureCode, RenderJobDoc, RenderJobStatusResponse } from "./types.js";

/**
 * The job lifecycle, called from three places: the API (create), the
 * `renders` worker (runNextStep), and the `finalize` worker (collectStep).
 * The webhook and the reconciler only ever enqueue — they decide nothing.
 *
 *   create ─▶ renders: runNextStep ─▶ vendor ─▶ webhook/reconciler
 *                 ▲                                    │
 *                 └──── finalize: collectStep ◀────────┘
 *
 * Every step's input is the previous step's artifact. `runNextStep` finds
 * the lowest unfinished step and either submits it to the vendor (edit,
 * sheet) or hands it to finalize (ffmpeg). `collectStep` reads the result,
 * stores the artifact, and re-enqueues the job for its next step. Both are
 * idempotent: a step already terminal is skipped, so a duplicated webhook
 * or a retried queue job costs nothing.
 */

const SIGNED_URL_TTL_SECONDS = 60 * 60 * 4;
const DURATION_TOLERANCE_SECONDS = 0.1;
const SHEET_SIZE = { width: 3840, height: 2160 } as const;
const SHEET_QUALITY = "high" as const;
const POLL_AFTER_MS = 2 * 60 * 1000;
const VENDOR_TIMEOUT_MS = 20 * 60 * 1000;

const SHEET_PROMPT_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../prompts/sheet.txt"
);

export class Manager {
  static async createRenderJob(
    project: ProjectDoc,
    characters: CharacterDoc[]
  ): Promise<RenderJobDoc> {
    const job = await Repo.create({
      kind: "render",
      projectId: project._id,
      characterId: null,
      userId: project.userId,
      provider: getProvider().name,
      status: "queued",
      creditsHeld: 0,
      estimatedCostUsd: null,
      billableUnits: null,
      failureCode: null,
      failureDetail: null,
      inputs: {
        sourceVideoKey: project.pipelineSnapshot.sourceVideoKey,
        characters: characters.map((c) => ({
          characterId: c._id,
          generation: c.generation,
          sheetKeys: [...c.sheetKeys],
        })),
        photoKeys: [],
      },
    });
    await StepRepo.createMany(
      project.pipelineSnapshot.steps.map((step, stepIndex) => ({
        jobId: job._id,
        stepIndex,
        type: step.type,
      }))
    );
    await ProjectRepo.setStatus(project._id, "rendering");
    await enqueueRender({ jobId: job._id.toString() });
    return job;
  }

  /**
   * The free path: redraw the overlay over the stored master. One ffmpeg
   * step at index 0, so `collectFfmpeg` finds no previous step and falls
   * back to `project.masterKey`. No vendor call, no credits.
   */
  static async createReExportJob(project: ProjectDoc): Promise<RenderJobDoc> {
    if (project.masterKey == null) throw new Error(`Project ${project._id} has no master`);
    const job = await Repo.create({
      kind: "render",
      projectId: project._id,
      characterId: null,
      userId: project.userId,
      provider: getProvider().name,
      status: "queued",
      creditsHeld: 0,
      estimatedCostUsd: null,
      billableUnits: null,
      failureCode: null,
      failureDetail: null,
      inputs: { sourceVideoKey: project.masterKey, characters: [], photoKeys: [] },
    });
    await StepRepo.createMany([{ jobId: job._id, stepIndex: 0, type: "ffmpeg" }]);
    await ProjectRepo.setStatus(project._id, "rendering");
    await enqueueRender({ jobId: job._id.toString() });
    return job;
  }

  static async createSheetJob(character: CharacterDoc, photoKeys: string[]): Promise<RenderJobDoc> {
    const job = await Repo.create({
      kind: "sheet",
      projectId: null,
      characterId: character._id,
      userId: character.userId,
      provider: getProvider().name,
      status: "queued",
      creditsHeld: 0,
      estimatedCostUsd: null,
      billableUnits: null,
      failureCode: null,
      failureDetail: null,
      inputs: { sourceVideoKey: null, characters: [], photoKeys },
    });
    await StepRepo.createMany([{ jobId: job._id, stepIndex: 0, type: "sheet" }]);
    await CharacterRepo.setStatus(character._id, "pending");
    await enqueueRender({ jobId: job._id.toString() });
    return job;
  }

  /** `renders` worker. Submits the next vendor step, or hands an ffmpeg step to finalize. */
  static async runNextStep(jobId: string): Promise<void> {
    const job = await Repo.findById(jobId);
    if (job === null) throw new Error(`Job ${jobId} not found`);
    if (job.status !== "queued" && job.status !== "processing") return;

    const steps = await StepRepo.listByJob(job._id);
    const step = steps.find((s) => s.status === "queued");
    if (step === undefined) {
      if (steps.every((s) => s.status === "completed")) await Manager.completeJob(job, steps);
      return;
    }

    if (step.type === "ffmpeg") {
      await enqueueFinalize({ stepId: step._id.toString() });
      return;
    }

    const storage = getStorage();
    const provider = getProvider();
    const webhookUrl = process.env.VENDOR_WEBHOOK_URL ?? null;

    try {
      if (step.type === "sheet") {
        const photoUrls = await Promise.all(
          job.inputs.photoKeys.map((k) => storage.signedGetUrl(k, SIGNED_URL_TTL_SECONDS))
        );
        const prompt = await readFile(SHEET_PROMPT_PATH, "utf8");
        const submitted = await provider.submitSheet(
          { photoUrls, prompt, size: SHEET_SIZE, quality: SHEET_QUALITY },
          webhookUrl
        );
        await StepRepo.markSubmitted(step._id, {
          model: submitted.model,
          vendorRequestId: submitted.providerJobId,
          prompt,
        });
      } else {
        const project = await Manager.projectOf(job);
        const template = project.pipelineSnapshot.steps[step.stepIndex];
        if (template?.promptTemplate == null) {
          throw new Error(`Step ${step.stepIndex} of job ${jobId} has no prompt template`);
        }
        const fieldValues = Object.fromEntries(project.fieldValues);
        const built = buildEditPrompt(template.promptTemplate, job.inputs.characters, fieldValues);
        const sourceVideoUrl = await storage.signedGetUrl(
          job.inputs.sourceVideoKey as string,
          SIGNED_URL_TTL_SECONDS
        );
        const referenceImageUrls = await Promise.all(
          built.referenceKeys.map((k) => storage.signedGetUrl(k, SIGNED_URL_TTL_SECONDS))
        );
        const submitted = await provider.submitEdit(
          {
            sourceVideoUrl,
            referenceImageUrls,
            prompt: built.prompt,
            durationSeconds: project.pipelineSnapshot.durationSeconds,
            resolution: project.pipelineSnapshot.resolution,
            aspectRatio: project.pipelineSnapshot.aspectRatio,
            audio: project.pipelineSnapshot.audio,
            seed: project.pipelineSnapshot.seed,
          },
          webhookUrl
        );
        await StepRepo.markSubmitted(step._id, {
          model: submitted.model,
          vendorRequestId: submitted.providerJobId,
          prompt: built.prompt,
        });
      }
      if (job.status === "queued") await Repo.markProcessing(job._id);
    } catch (err) {
      await StepRepo.markFailed(step._id, messageOf(err));
      await Manager.failJob(job, "vendor_failed", messageOf(err));
    }
  }

  /** `finalize` worker. Reads a finished step's result and moves the job on. */
  static async collectStep(stepId: string): Promise<void> {
    const step = await StepRepo.findById(stepId);
    if (step === null) throw new Error(`Step ${stepId} not found`);
    if (step.status === "completed" || step.status === "failed") return;
    const job = await Repo.findById(step.jobId);
    if (job === null) throw new Error(`Job ${step.jobId} not found`);
    if (job.status !== "processing" && job.status !== "queued") return;

    const scratch = await mkdtemp(join(tmpdir(), `creator-${job._id}-`));
    try {
      if (step.type === "ffmpeg") {
        await Manager.collectFfmpeg(job, step, scratch);
      } else {
        await Manager.collectVendor(job, step, scratch);
      }
    } catch (err) {
      await StepRepo.markFailed(step._id, messageOf(err));
      await Manager.failJob(
        job,
        step.type === "ffmpeg" ? "ffmpeg_error" : "vendor_failed",
        messageOf(err)
      );
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  /**
   * A delivery names a vendor request id and nothing we trust beyond that:
   * the step is looked up and finalize asks the vendor for the result
   * itself. Unknown ids and already-finished steps are acknowledged and
   * dropped — returning anything but 200 only earns a retry.
   */
  static async onWebhook(event: WebhookEvent): Promise<"enqueued" | "ignored" | "unknown"> {
    const step = await StepRepo.findByVendorRequestId(event.providerJobId);
    if (step === null) return "unknown";
    if (step.status !== "submitted") return "ignored";
    await enqueueFinalize({ stepId: step._id.toString() });
    return "enqueued";
  }

  /**
   * The sweeper. Anything submitted and not heard back from is polled —
   * the webhook may have been lost, or there is no public URL in dev —
   * and anything past the vendor timeout is failed and refunded.
   */
  static async reconcile(now = new Date()): Promise<{ polled: number; timedOut: number }> {
    const stale = await StepRepo.listSubmittedSince(new Date(now.getTime() - POLL_AFTER_MS));
    let polled = 0;
    let timedOut = 0;
    for (const step of stale) {
      const age = now.getTime() - (step.submittedAt?.getTime() ?? now.getTime());
      if (age > VENDOR_TIMEOUT_MS) {
        const job = await Repo.findById(step.jobId);
        await StepRepo.markFailed(step._id, "vendor_timeout");
        if (job !== null)
          await Manager.failJob(
            job,
            "vendor_timeout",
            `No result after ${Math.round(age / 60000)} min`
          );
        timedOut += 1;
      } else {
        await enqueueFinalize({ stepId: step._id.toString() });
        polled += 1;
      }
    }
    return { polled, timedOut };
  }

  /** What `GET /projects/:id/status` shows. `failureDetail` stays out — it is a vendor message, not a user one. */
  static toStatusResponse(job: RenderJobDoc): RenderJobStatusResponse {
    return {
      jobId: job._id.toString(),
      kind: job.kind,
      status: job.status,
      failureCode: job.failureCode ?? null,
      startedAt: job.startedAt?.toISOString() ?? null,
      finishedAt: job.finishedAt?.toISOString() ?? null,
      createdAt: job.createdAt.toISOString(),
    };
  }

  static async failJob(job: RenderJobDoc, code: FailureCode, detail: string | null): Promise<void> {
    const status = code === "nsfw" ? "nsfw" : "failed";
    await Repo.markFailed(job._id, status, code, detail);
    if (job.projectId != null) await ProjectRepo.setStatus(job.projectId, "failed", code);
    if (job.characterId != null) {
      await CharacterRepo.setStatus(job.characterId, code === "nsfw" ? "rejected" : "failed");
    }
  }

  private static async collectVendor(
    job: RenderJobDoc,
    step: RenderStepDoc,
    scratch: string
  ): Promise<void> {
    if (step.vendorRequestId == null || step.model == null) {
      throw new Error(`Step ${step._id} was never submitted`);
    }
    const status = await getProvider().getStatus({
      providerJobId: step.vendorRequestId,
      model: step.model,
    });
    if (status.state === "pending" || status.state === "running") return;
    if (status.state === "failed") {
      await StepRepo.markFailed(step._id, status.reason);
      await Manager.failJob(job, status.refused ? "nsfw" : "vendor_failed", status.reason);
      return;
    }

    const storage = getStorage();
    if (status.kind === "image") {
      if (job.characterId == null) throw new Error("Sheet job has no character");
      const character = await CharacterRepo.findById(job.characterId);
      if (character === null) throw new Error("Character vanished mid-sheet");
      const sheetPath = join(scratch, "sheet.png");
      await downloadToFile(status.url, sheetPath);
      const generation =
        character.sheetKeys.length > 0 ? character.generation + 1 : character.generation;
      const prefix = `characters/${character._id}/g${generation}`;
      await storage.putFile(`${prefix}/sheet.png`, sheetPath, "image/png");
      const panels = await splitSheet(sheetPath, scratch);
      const keys: string[] = [];
      for (const [i, panel] of SHEET_PANELS.entries()) {
        const key = `${prefix}/${panel}.png`;
        await storage.putFile(key, panels[i] as string, "image/png");
        keys.push(key);
      }
      await CharacterRepo.setSheet(character._id, keys, generation);
      await StepRepo.markCompleted(step._id, {
        artifactKey: `${prefix}/sheet.png`,
        billableUnits: status.billableUnits,
      });
      await enqueueRender({ jobId: job._id.toString() });
      return;
    }

    const project = await Manager.projectOf(job);
    const masterPath = join(scratch, "master.mp4");
    await downloadToFile(status.url, masterPath);
    const observed = await probeDuration(masterPath);
    const expected = project.pipelineSnapshot.durationSeconds;
    if (Math.abs(observed - expected) > DURATION_TOLERANCE_SECONDS) {
      await StepRepo.markFailed(
        step._id,
        `duration ${observed.toFixed(2)}s, expected ${expected}s`
      );
      await Manager.failJob(
        job,
        "duration_mismatch",
        `Vendor returned ${observed.toFixed(2)}s for a ${expected}s template`
      );
      return;
    }
    const masterKey = `projects/${project._id}/${job._id}/master.mp4`;
    await storage.putFile(masterKey, masterPath, "video/mp4");
    await ProjectRepo.setOutputs(project._id, { masterKey });
    await StepRepo.markCompleted(step._id, {
      artifactKey: masterKey,
      actualPrompt: status.actualPrompt,
      billableUnits: status.billableUnits,
    });
    await enqueueRender({ jobId: job._id.toString() });
  }

  private static async collectFfmpeg(
    job: RenderJobDoc,
    step: RenderStepDoc,
    scratch: string
  ): Promise<void> {
    const project = await Manager.projectOf(job);
    const steps = await StepRepo.listByJob(job._id);
    const previous = steps[step.stepIndex - 1];
    const masterKey = previous?.artifactKey ?? project.masterKey;
    if (masterKey == null) throw new Error("No master to overlay");

    const storage = getStorage();
    const masterPath = join(scratch, "master.mp4");
    const exportPath = join(scratch, "export.mp4");
    const posterPath = join(scratch, "poster.jpg");
    await storage.getToFile(masterKey, masterPath);

    const defaults = project.pipelineSnapshot.steps[step.stepIndex]?.overlayDefaults ?? null;
    const overlay = project.overlayConfig ?? overlayFromDefaults(project, defaults);
    const durationSeconds = project.pipelineSnapshot.durationSeconds;
    await renderExport({ masterPath, outPath: exportPath, overlay, durationSeconds });
    await posterFrame(
      exportPath,
      posterPath,
      Math.min(durationSeconds - 0.5, (overlay?.fadeInAt ?? 0) + 1)
    );

    const exportKey = `projects/${project._id}/export.mp4`;
    const posterKey = `projects/${project._id}/poster.jpg`;
    await storage.putFile(exportKey, exportPath, "video/mp4");
    await storage.putFile(posterKey, posterPath, "image/jpeg");
    await ProjectRepo.setOutputs(project._id, { exportKey, posterKey });
    if (project.overlayConfig == null && overlay !== null) {
      await ProjectRepo.setOverlay(project._id, overlay);
    }
    await StepRepo.markCompleted(step._id, { artifactKey: exportKey });
    await enqueueRender({ jobId: job._id.toString() });
  }

  private static async completeJob(job: RenderJobDoc, steps: RenderStepDoc[]): Promise<void> {
    const units = steps.reduce<number | null>(
      (sum, s) => (s.billableUnits == null ? sum : (sum ?? 0) + s.billableUnits),
      null
    );
    await Repo.markCompleted(job._id, units);
    if (job.projectId != null) await ProjectRepo.setStatus(job.projectId, "complete");
  }

  private static async projectOf(job: RenderJobDoc): Promise<ProjectDoc> {
    if (job.projectId == null) throw new Error(`Job ${job._id} has no project`);
    const project = await ProjectRepo.findById(job.projectId);
    if (project === null) throw new Error(`Project ${job.projectId} not found`);
    return project;
  }
}

/**
 * First render of a project: no overlay chosen yet, so the template's
 * defaults plus the project's field values become the initial config.
 * `name` and `date` are the two conventional field keys; a template with
 * different keys gets empty lines until the user edits them.
 */
function overlayFromDefaults(
  project: ProjectDoc,
  defaults: {
    font: string;
    color: string;
    position: "upper-third" | "centre" | "lower-third";
    fadeInAt: number;
  } | null
) {
  if (defaults === null) return null;
  return {
    line1: project.fieldValues.get("name") ?? "",
    line2: project.fieldValues.get("date") ?? "",
    font: defaults.font,
    color: defaults.color,
    position: defaults.position,
    fadeInAt: defaults.fadeInAt,
  };
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
