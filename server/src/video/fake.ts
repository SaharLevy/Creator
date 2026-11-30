import { randomUUID } from "node:crypto";
import {
  type EditRequest,
  type JobRef,
  type JobStatus,
  providerNameSchema,
  type SheetRequest,
  type Submitted,
  type VideoProvider,
  type WebhookEvent,
} from "./provider.js";

/**
 * An in-memory vendor for tests and dry runs. Every job completes on the
 * next `getStatus` call unless a test scripted otherwise with `willFail`,
 * `willRefuse`, `pendingCalls` (still in the vendor's queue), `runningCalls`
 * or `unreachableCalls` (throws, as a network error would). `outputUrl` is
 * whatever the test wants finalize to download — a `file://` path to a
 * fixture, usually. Left null, an edit returns its own source video, which
 * already has the template's length; the source rides in the request id, so
 * any worker can answer for an edit another one submitted, as the dry run
 * needs. Webhook verification accepts a
 * body that says `{"request_id": "...", "status": "OK"}` and nothing else,
 * so a route test can post one by hand.
 */
export class FakeProvider implements VideoProvider {
  readonly name = providerNameSchema.enum.fake;

  readonly submitted: Array<{
    kind: "edit" | "sheet";
    req: EditRequest | SheetRequest;
    ref: JobRef;
  }> = [];
  outputUrl: string | null = null;
  sheetUrl = "file:///fake/sheet.png";
  willFail: string | null = null;
  willRefuse = false;
  pendingCalls = 0;
  runningCalls = 0;
  unreachableCalls = 0;

  async submitEdit(req: EditRequest): Promise<Submitted> {
    const source = Buffer.from(req.sourceVideoUrl).toString("base64url");
    const ref = { providerJobId: `${randomUUID()}.${source}`, model: "fake/edit" };
    this.submitted.push({ kind: "edit", req, ref });
    return { ...ref, estimatedCostUsd: this.estimateCostUsd(req) };
  }

  async submitSheet(req: SheetRequest): Promise<Submitted> {
    const ref = { providerJobId: randomUUID(), model: "fake/sheet" };
    this.submitted.push({ kind: "sheet", req, ref });
    return { ...ref, estimatedCostUsd: this.estimateCostUsd(req) };
  }

  async getStatus(ref: JobRef): Promise<JobStatus> {
    if (this.unreachableCalls > 0) {
      this.unreachableCalls -= 1;
      throw new Error("fake: status unreachable");
    }
    if (this.pendingCalls > 0) {
      this.pendingCalls -= 1;
      return { state: "pending" };
    }
    if (this.runningCalls > 0) {
      this.runningCalls -= 1;
      return { state: "running" };
    }
    if (this.willRefuse) {
      return { state: "failed", reason: "content_policy_violation", refused: true };
    }
    if (this.willFail !== null) {
      return { state: "failed", reason: this.willFail, refused: false };
    }
    if (ref.model === "fake/sheet") {
      return { state: "done", kind: "image", url: this.sheetUrl, billableUnits: 1 };
    }
    const source = Buffer.from(ref.providerJobId.split(".")[1] ?? "", "base64url").toString();
    return {
      state: "done",
      kind: "video",
      url: this.outputUrl ?? source,
      actualPrompt: null,
      billableUnits: 1,
    };
  }

  async verifyWebhook(rawBody: Buffer): Promise<WebhookEvent | null> {
    try {
      const body = JSON.parse(rawBody.toString("utf8")) as { request_id?: string };
      if (typeof body.request_id !== "string") return null;
      return { providerJobId: body.request_id };
    } catch {
      return null;
    }
  }

  editUsdPerSecond(): number {
    return 0.1;
  }

  estimateCostUsd(req: EditRequest | SheetRequest): number {
    return "durationSeconds" in req ? req.durationSeconds * this.editUsdPerSecond() : 0.1;
  }

  reset(): void {
    this.submitted.length = 0;
    this.outputUrl = null;
    this.willFail = null;
    this.willRefuse = false;
    this.pendingCalls = 0;
    this.runningCalls = 0;
    this.unreachableCalls = 0;
  }
}
