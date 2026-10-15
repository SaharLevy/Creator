import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  characterStatusSchema,
  failureCodeSchema,
  projectStatusSchema,
  renderJobKindSchema,
  renderJobStatusSchema,
} from "@creator/shared";
import type { Types } from "mongoose";
import { Repo as CharacterRepo } from "../characters/repo.js";
import type { CharacterDoc } from "../characters/types.js";
import { enqueueFinalize, enqueueRender } from "../config/queues.js";
import { type OverlaySpec, posterFrame, renderExport } from "../media/overlay.js";
import { probeDuration } from "../media/probe.js";
import { sheetStorageKeys, splitSheet } from "../media/sheetSplit.js";
import { Repo as ProjectRepo } from "../projects/repo.js";
import type { ProjectDoc } from "../projects/types.js";
import { renderStepStatusSchema, renderStepTypeSchema } from "../renderSteps/model.js";
import { Repo as StepRepo } from "../renderSteps/repo.js";
import type { RenderStepDoc, SubmittedFields } from "../renderSteps/types.js";
import { getStorage } from "../storage/index.js";
import { downloadToFile } from "../utils/download.js";
import { getProvider } from "../video/index.js";
import type { VideoProvider, WebhookEvent } from "../video/provider.js";
import { buildEditPrompt } from "./prompt.js";
import { Repo } from "./repo.js";
import type { FailureCode, RenderJobDoc, SheetJobDoc, VideoJobDoc } from "./types.js";

/**
 * The job lifecycle, called from three places: the API (create), the
 * `renders` worker (runNextStep), and the `finalize` worker (collectStep).
 * The webhook and the reconciler only ever enqueue or fail — they never do
 * a step's work themselves.
 *
 *   create ─▶ renders: runNextStep ─▶ vendor ─▶ webhook/reconciler
 *                 ▲                                    │
 *                 └──── finalize: collectStep ◀────────┘
 *
 * Every step's input is the previous step's artifact. `runNextStep` finds
 * the lowest unfinished step and either submits it to the vendor (edit,
 * sheet) or hands it to finalize (ffmpeg). `collectStep` reads the result,
 * stores the artifact, and re-enqueues the job for its next step.
 *
 * Any of these can run twice for the same step: a duplicate webhook, a
 * reconciler retry, a worker that crashed after the work but before the
 * write. Each takes a claim on the step first (`renderSteps/repo.ts`), so
 * the second run finds the claim gone and does nothing. Outputs go to keys
 * fixed by the job, so a re-run overwrites with the same bytes instead of
 * adding more.
 */

const SIGNED_URL_TTL_SECONDS = 60 * 60 * 4;
const DURATION_TOLERANCE_SECONDS = 0.1;
const SHEET_SIZE = { width: 3840, height: 2160 } as const;
const SHEET_QUALITY = "high" as const;

/** A submitted step with no webhook after this long is polled. */
const POLL_AFTER_MS = 2 * 60 * 1000;
/** A step the vendor says is running, with no result after this long, is failed. */
const VENDOR_TIMEOUT_MS = 20 * 60 * 1000;
/**
 * A step still waiting in the vendor's own queue, or one we can't get a
 * status for, is given longer: fal queues requests past the account's
 * concurrency cap, and a paid render mustn't be thrown away for waiting.
 */
const VENDOR_QUEUE_TIMEOUT_MS = 60 * 60 * 1000;
/** A submit claim this old means the worker died mid-call. Failed, never resubmitted. */
const SUBMIT_CLAIM_TIMEOUT_MS = 5 * 60 * 1000;
/** A collect claim this old means the worker died mid-collect. Released, so it runs again. */
const COLLECT_CLAIM_TIMEOUT_MS = 10 * 60 * 1000;
/**
 * A queued step idle this long lost its queue entry; it is enqueued again.
 * It is never failed for waiting: the reconciler runs in the worker
 * process, so a step can only sit this long while the workers were down,
 * and they're back by the time this runs.
 */
const REQUEUE_AFTER_MS = 5 * 60 * 1000;

const SHEET_PROMPT_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../prompts/sheet.txt"
);

export interface ReconcileResult {
  polled: number;
  timedOut: number;
  requeued: number;
  stalled: number;
  released: number;
}

export class Manager {
  /**
   * Called after `ProjectRepo.claimForRender`, which already moved the
   * project to `rendering`. Three writes with no transaction: job, steps,
   * queue entry. If the job write fails, the project is left `rendering`
   * with no job, and `ProjectManager.failOrphans` frees it. If the steps
   * write fails, `reconcile` fails the stepless job as `stalled`. A lost
   * queue entry is re-enqueued by `reconcile`.
   */
  static async createVideoJob(
    project: ProjectDoc,
    characters: CharacterDoc[]
  ): Promise<VideoJobDoc> {
    const job = await Repo.createVideoJob({
      projectId: project._id,
      userId: project.userId,
      provider: getProvider().name,
      sourceVideoKey: project.pipelineSnapshot.sourceVideoKey,
      characters: characters.map((c) => ({ characterId: c._id, sheetKeys: [...c.sheetKeys] })),
    });
    await StepRepo.createMany(
      project.pipelineSnapshot.steps.map((step, stepIndex) => ({
        jobId: job._id,
        stepIndex,
        type: step.type,
      }))
    );
    await enqueueRender({ jobId: job._id.toString() });
    return job;
  }

  /**
   * The character is already `pending`: a new one by schema default, a
   * regenerated one by `CharacterRepo.claimForSheet`. The generation this
   * sheet will become is fixed here, on the job. Same recovery as
   * `createVideoJob`: no job means `CharacterManager.failOrphans` fails the
   * pending character, no steps means `reconcile` fails the job.
   */
  static async createSheetJob(character: CharacterDoc, photoKeys: string[]): Promise<SheetJobDoc> {
    const newGeneration =
      character.sheetKeys.length > 0 ? character.generation + 1 : character.generation;
    const job = await Repo.createSheetJob({
      characterId: character._id,
      userId: character.userId,
      provider: getProvider().name,
      photoKeys,
      newGeneration,
    });
    await StepRepo.createMany([
      { jobId: job._id, stepIndex: 0, type: renderStepTypeSchema.enum.sheet },
    ]);
    await enqueueRender({ jobId: job._id.toString() });
    return job;
  }

  /**
   * `renders` worker. Looks at the lowest step not yet completed and acts
   * only if it is still `queued`; anything else is in flight or finished,
   * and belongs to whoever holds it.
   */
  static async runNextStep(jobId: Types.ObjectId): Promise<void> {
    const job = await Repo.findById(jobId);
    if (!isActive(job)) return;

    const steps = await StepRepo.listByJob(job._id);
    if (steps.length === 0) return;
    const step = steps.find((s) => s.status !== renderStepStatusSchema.enum.completed);
    if (step === undefined) {
      await Manager.completeJob(job, steps);
      return;
    }
    if (step.status !== renderStepStatusSchema.enum.queued) return;

    if (step.type === renderStepTypeSchema.enum.ffmpeg) {
      if (await StepRepo.handToFinalize(step._id)) {
        await enqueueFinalize({ stepId: step._id.toString() });
      }
      return;
    }

    if (!(await StepRepo.claimForSubmit(step._id))) return;
    try {
      await Manager.submit(job, step);
      await Repo.markProcessing(job._id);
    } catch (err) {
      const failed = await StepRepo.markFailed(
        step._id,
        renderStepStatusSchema.enum.submitting,
        messageOf(err)
      );
      if (failed) await Manager.failJob(job, failureCodeSchema.enum.vendor_failed, messageOf(err));
    }
  }

  /** `finalize` worker. Reads a finished step's result and moves the job on. */
  static async collectStep(stepId: Types.ObjectId): Promise<void> {
    const step = await StepRepo.findById(stepId);
    const job = await Repo.findById(step.jobId);
    if (!isActive(job)) return;
    if (!(await StepRepo.claimForCollect(step._id))) return;

    const scratch = await mkdtemp(join(tmpdir(), `creator-${job._id}-`));
    try {
      if (
        job.kind === renderJobKindSchema.enum.render &&
        step.type === renderStepTypeSchema.enum.ffmpeg
      ) {
        await Manager.collectFfmpeg(job, step, scratch);
      } else {
        await Manager.collectVendor(job, step, scratch);
      }
    } catch (err) {
      const failed = await StepRepo.markFailed(
        step._id,
        renderStepStatusSchema.enum.collecting,
        messageOf(err)
      );
      if (failed) {
        await Manager.failJob(
          job,
          step.type === renderStepTypeSchema.enum.ffmpeg
            ? failureCodeSchema.enum.ffmpeg_error
            : failureCodeSchema.enum.vendor_failed,
          messageOf(err)
        );
      }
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
    if (!step) return "unknown";
    if (step.status !== renderStepStatusSchema.enum.submitted) return "ignored";
    await enqueueFinalize({ stepId: step._id.toString() });
    return "enqueued";
  }

  /**
   * The sweeper, once a minute from the worker. Every check only looks at
   * records older than its cutoff, and every action is safe to repeat:
   *
   * - submitted and quiet → polled (the webhook may be lost, or dev has no
   *   public URL). Past the vendor timeout the vendor is asked first; only a
   *   render it still reports as unfinished is failed.
   * - claimed for submit and abandoned → failed as `stalled`. The vendor may
   *   have the request, so submitting again could charge twice.
   * - claimed for collect and abandoned → released, and collected again.
   * - queued and idle → its queue entry was lost, so it is enqueued again.
   *   A job whose steps are all done is enqueued too, so it completes.
   */
  static async reconcile(now = new Date()): Promise<ReconcileResult> {
    const result: ReconcileResult = {
      polled: 0,
      timedOut: 0,
      requeued: 0,
      stalled: 0,
      released: 0,
    };
    const ago = (ms: number) => new Date(now.getTime() - ms);

    for (const step of await StepRepo.listSubmittedBefore(ago(POLL_AFTER_MS))) {
      const age = now.getTime() - (step.submittedAt?.getTime() ?? now.getTime());
      const outcome =
        age > VENDOR_TIMEOUT_MS && step.type !== renderStepTypeSchema.enum.ffmpeg
          ? await Manager.expireIfUnfinished(step, age)
          : "poll";
      if (outcome === "poll") {
        await enqueueFinalize({ stepId: step._id.toString() });
        result.polled += 1;
      } else if (outcome === "timedOut") {
        result.timedOut += 1;
      }
    }

    const abandonedSubmits = await StepRepo.listClaimedBefore(
      renderStepStatusSchema.enum.submitting,
      ago(SUBMIT_CLAIM_TIMEOUT_MS)
    );
    for (const step of abandonedSubmits) {
      const failed = await StepRepo.markFailed(
        step._id,
        renderStepStatusSchema.enum.submitting,
        "interrupted mid-submit"
      );
      if (!failed) continue;
      await Manager.failJob(
        await Repo.findById(step.jobId),
        failureCodeSchema.enum.stalled,
        "Worker stopped during the vendor call"
      );
      result.stalled += 1;
    }

    const abandonedCollects = await StepRepo.listClaimedBefore(
      renderStepStatusSchema.enum.collecting,
      ago(COLLECT_CLAIM_TIMEOUT_MS)
    );
    for (const step of abandonedCollects) {
      if (await StepRepo.releaseCollect(step._id)) result.released += 1;
    }

    for (const job of await Repo.listActiveBefore(ago(REQUEUE_AFTER_MS))) {
      const steps = await StepRepo.listByJob(job._id);
      if (steps.length === 0) {
        await Manager.failJob(job, failureCodeSchema.enum.stalled, "Job was created without steps");
        result.stalled += 1;
        continue;
      }
      const step = steps.find((s) => s.status !== renderStepStatusSchema.enum.completed);
      if (step !== undefined && step.status !== renderStepStatusSchema.enum.queued) continue;
      const previous = step === undefined ? steps.at(-1) : steps[step.stepIndex - 1];
      const idle = now.getTime() - (previous?.finishedAt ?? job.createdAt).getTime();
      if (idle > REQUEUE_AFTER_MS) {
        await enqueueRender({ jobId: job._id.toString() });
        result.requeued += 1;
      }
    }
    return result;
  }

  /**
   * A submitted step past the vendor timeout. The vendor is asked before
   * anything is failed: a finished or failed render is handed to collect
   * like any other, so a result we paid for is never thrown away. Only a
   * render still unfinished past its limit is failed.
   */
  private static async expireIfUnfinished(
    step: RenderStepDoc,
    age: number
  ): Promise<"poll" | "wait" | "timedOut"> {
    const job = await Repo.findById(step.jobId);
    if (!isActive(job) || step.vendorRequestId == null || step.model == null) return "poll";
    let state: "pending" | "running" | "done" | "failed" | "unreachable";
    try {
      state = (
        await providerFor(job).getStatus({ providerJobId: step.vendorRequestId, model: step.model })
      ).state;
    } catch {
      state = "unreachable";
    }
    if (state === "done" || state === "failed") return "poll";
    const limit = state === "running" ? VENDOR_TIMEOUT_MS : VENDOR_QUEUE_TIMEOUT_MS;
    if (age <= limit) return "wait";
    const failed = await StepRepo.markFailed(
      step._id,
      renderStepStatusSchema.enum.submitted,
      "vendor_timeout"
    );
    if (!failed) return "wait";
    await Manager.failJob(
      job,
      failureCodeSchema.enum.vendor_timeout,
      `No result after ${Math.round(age / 60000)} min`
    );
    return "timedOut";
  }

  static async failJob(job: RenderJobDoc, code: FailureCode, detail: string | null): Promise<void> {
    const refused = code === failureCodeSchema.enum.nsfw;
    const failed = await Repo.markFailed(
      job._id,
      refused ? renderJobStatusSchema.enum.nsfw : renderJobStatusSchema.enum.failed,
      code,
      detail
    );
    if (!failed) return;
    if (job.kind === renderJobKindSchema.enum.render) {
      await ProjectRepo.setStatus(job.projectId, projectStatusSchema.enum.failed, code);
    } else {
      await CharacterRepo.setStatus(
        job.characterId,
        refused ? characterStatusSchema.enum.rejected : characterStatusSchema.enum.failed
      );
    }
  }

  private static async submit(job: RenderJobDoc, step: RenderStepDoc): Promise<void> {
    const provider = providerFor(job);
    const storage = getStorage();
    const webhookUrl = process.env.VENDOR_WEBHOOK_URL ?? null;

    if (job.kind === renderJobKindSchema.enum.sheet) {
      const photoUrls = await Promise.all(
        job.photoKeys.map((k) => storage.signedGetUrl(k, SIGNED_URL_TTL_SECONDS))
      );
      const prompt = await readFile(SHEET_PROMPT_PATH, "utf8");
      const submitted = await provider.submitSheet(
        { photoUrls, prompt, size: SHEET_SIZE, quality: SHEET_QUALITY },
        webhookUrl
      );
      await Manager.recordSubmit(step, {
        model: submitted.model,
        vendorRequestId: submitted.providerJobId,
        prompt,
        estimatedCostUsd: submitted.estimatedCostUsd,
      });
      return;
    }

    const project = await Manager.projectOf(job);
    const template = project.pipelineSnapshot.steps[step.stepIndex];
    if (template?.promptTemplate == null) {
      throw new Error(`Step ${step.stepIndex} of job ${job._id} has no prompt template`);
    }
    const fieldValues = Object.fromEntries(project.fieldValues);
    const built = buildEditPrompt(template.promptTemplate, job.characters, fieldValues);
    const sourceVideoUrl = await storage.signedGetUrl(job.sourceVideoKey, SIGNED_URL_TTL_SECONDS);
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
    await Manager.recordSubmit(step, {
      model: submitted.model,
      vendorRequestId: submitted.providerJobId,
      prompt: built.prompt,
      estimatedCostUsd: submitted.estimatedCostUsd,
    });
  }

  /**
   * The vendor has the request and will bill for it. If the step moved
   * while we were submitting (the reconciler failed it as abandoned), the
   * write finds nothing; the request id is logged so the orphaned render
   * can be found in the vendor's dashboard.
   */
  private static async recordSubmit(step: RenderStepDoc, fields: SubmittedFields): Promise<void> {
    if (!(await StepRepo.markSubmitted(step._id, fields))) {
      console.error(
        `[submit] step ${step._id} moved during submit; vendor request ${fields.vendorRequestId} is orphaned`
      );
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
    const provider = providerFor(job);
    let status: Awaited<ReturnType<VideoProvider["getStatus"]>>;
    try {
      status = await provider.getStatus({
        providerJobId: step.vendorRequestId,
        model: step.model,
      });
    } catch (err) {
      console.error(
        `[collect] step ${step._id}: status check failed, will retry: ${messageOf(err)}`
      );
      await StepRepo.releaseCollect(step._id);
      return;
    }
    if (status.state === "pending" || status.state === "running") {
      await StepRepo.releaseCollect(step._id);
      return;
    }
    if (status.state === "failed") {
      await StepRepo.markFailed(step._id, renderStepStatusSchema.enum.collecting, status.reason);
      await Manager.failJob(
        job,
        status.refused ? failureCodeSchema.enum.nsfw : failureCodeSchema.enum.vendor_failed,
        status.reason
      );
      return;
    }

    const storage = getStorage();
    if (job.kind === renderJobKindSchema.enum.sheet) {
      // biome-ignore lint/plugin: `kind` here is the vendor result union from video/, not a shared enum
      if (status.kind !== "image") throw new Error(`Sheet job ${job._id} got a ${status.kind}`);
      const character = await CharacterRepo.findById(job.characterId, job.userId);
      const generation = job.newGeneration;
      const keys = sheetStorageKeys(character._id.toString(), generation);
      const sheetPath = join(scratch, "sheet.png");
      await downloadToFile(status.url, sheetPath);
      await storage.putFile(keys.sheet, sheetPath, "image/png");
      const panelPaths = await splitSheet(sheetPath, scratch);
      if (panelPaths.length !== keys.panels.length) {
        throw new Error(`Expected ${keys.panels.length} panels, got ${panelPaths.length}`);
      }
      for (const [i, key] of keys.panels.entries()) {
        await storage.putFile(key, panelPaths[i] as string, "image/png");
      }
      await CharacterRepo.setSheet(character._id, keys.panels, generation);
      await StepRepo.markCompleted(step._id, {
        artifactKey: keys.sheet,
        billableUnits: status.billableUnits,
      });
      await enqueueRender({ jobId: job._id.toString() });
      return;
    }

    // biome-ignore lint/plugin: `kind` here is the vendor result union from video/, not a shared enum
    if (status.kind !== "video") throw new Error(`Render job ${job._id} got a ${status.kind}`);
    const project = await Manager.projectOf(job);
    const masterPath = join(scratch, "master.mp4");
    await downloadToFile(status.url, masterPath);
    const observed = await probeDuration(masterPath);
    const expected = project.pipelineSnapshot.durationSeconds;
    if (Math.abs(observed - expected) > DURATION_TOLERANCE_SECONDS) {
      await StepRepo.markFailed(
        step._id,
        renderStepStatusSchema.enum.collecting,
        `duration ${observed.toFixed(2)}s, expected ${expected}s`
      );
      await Manager.failJob(
        job,
        failureCodeSchema.enum.duration_mismatch,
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
    job: VideoJobDoc,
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
    const style = project.overlayConfig ?? styleFromDefaults(defaults);
    const overlay =
      defaults !== null && style !== null
        ? overlaySpec(defaults.lineFields, project.fieldValues, style)
        : null;
    const durationSeconds = project.pipelineSnapshot.durationSeconds;
    await renderExport({ masterPath, outPath: exportPath, overlay, durationSeconds });
    await posterFrame(
      exportPath,
      posterPath,
      Math.min(durationSeconds - 0.5, (overlay?.showAt ?? 0) + 1)
    );

    const exportKey = `projects/${project._id}/export.mp4`;
    const posterKey = `projects/${project._id}/poster.jpg`;
    await storage.putFile(exportKey, exportPath, "video/mp4");
    await storage.putFile(posterKey, posterPath, "image/jpeg");
    await ProjectRepo.setOutputs(project._id, { exportKey, posterKey });
    if (project.overlayConfig == null && style !== null) {
      await ProjectRepo.setOverlay(project._id, style);
    }
    await StepRepo.markCompleted(step._id, { artifactKey: exportKey });
    await enqueueRender({ jobId: job._id.toString() });
  }

  private static async completeJob(job: RenderJobDoc, steps: RenderStepDoc[]): Promise<void> {
    const completed = await Repo.markCompleted(job._id, {
      billableUnits: sumOrNull(steps.map((s) => s.billableUnits)),
      estimatedCostUsd: sumOrNull(steps.map((s) => s.estimatedCostUsd)),
    });
    if (completed && job.kind === renderJobKindSchema.enum.render) {
      await ProjectRepo.setStatus(job.projectId, projectStatusSchema.enum.complete);
    }
  }

  private static projectOf(job: VideoJobDoc): Promise<ProjectDoc> {
    return ProjectRepo.findForJob(job.projectId);
  }
}

type OverlayStyle = Omit<OverlaySpec, "line1" | "line2">;
type OverlayDefaults = OverlayStyle & { lineFields: string[] };

function isActive(job: RenderJobDoc): boolean {
  return (
    job.status === renderJobStatusSchema.enum.queued ||
    job.status === renderJobStatusSchema.enum.processing
  );
}

/** First render of a project: no style chosen yet, so the template's is used and then saved. */
function styleFromDefaults(defaults: OverlayDefaults | null): OverlayStyle | null {
  if (defaults === null) return null;
  return {
    font: defaults.font,
    color: defaults.color,
    position: defaults.position,
    showAt: defaults.showAt,
  };
}

/** The words come from `fieldValues`, placed on the lines the template names. */
export function overlaySpec(
  lineFields: string[],
  fieldValues: Map<string, string>,
  style: OverlayStyle
): OverlaySpec {
  const lineText = (i: number) => {
    const key = lineFields[i];
    return key === undefined ? "" : (fieldValues.get(key) ?? "");
  };
  return {
    line1: lineText(0),
    line2: lineText(1),
    font: style.font,
    color: style.color,
    position: style.position,
    showAt: style.showAt,
  };
}

/**
 * The adapter this job was submitted on. After a vendor switch, a job still
 * in flight is failed with a clear reason rather than asked about on a
 * vendor that never saw it.
 */
function providerFor(job: RenderJobDoc): VideoProvider {
  const provider = getProvider();
  if (provider.name !== job.provider) {
    throw new Error(`Submitted on ${job.provider}, but the current provider is ${provider.name}`);
  }
  return provider;
}

function sumOrNull(values: Array<number | null | undefined>): number | null {
  return values.reduce<number | null>((sum, v) => (v == null ? sum : (sum ?? 0) + v), null);
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
