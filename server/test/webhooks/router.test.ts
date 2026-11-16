import request from "supertest";
import { createApp } from "../../src/app.js";
import { type FinalizeJob, setQueuesForTest } from "../../src/config/queues.js";
import { VideoJob } from "../../src/renderJobs/model.js";
import { RenderStep } from "../../src/renderSteps/model.js";
import { FakeProvider } from "../../src/video/fake.js";
import { setProvider } from "../../src/video/index.js";
import { useMongo } from "../setup/mongo.js";

useMongo();

const finalizeQ: FinalizeJob[] = [];
const app = createApp();

beforeEach(() => {
  setProvider(new FakeProvider());
  finalizeQ.length = 0;
  setQueuesForTest({
    renders: { add: async () => undefined },
    finalize: { add: async (_n, d) => finalizeQ.push(d) },
    reExport: { add: async () => undefined },
  });
});

afterAll(() => {
  setProvider(null);
  setQueuesForTest(null);
});

async function submittedStep(vendorRequestId: string) {
  const job = await VideoJob.create({
    userId: "000000000000000000000001",
    provider: "fake",
    status: "processing",
    projectId: "000000000000000000000002",
    sourceVideoKey: "templates/source.mp4",
    characters: [
      { characterId: "000000000000000000000003", sheetKeys: ["characters/x/g1/face.png"] },
    ],
  });
  return RenderStep.create({
    jobId: job._id,
    stepIndex: 0,
    type: "edit",
    status: "submitted",
    model: "fake/edit",
    vendorRequestId,
    submittedAt: new Date(),
  });
}

describe("POST /api/webhooks/vendor", () => {
  it("rejects an unsigned delivery with 401", async () => {
    const res = await request(app)
      .post("/api/webhooks/vendor")
      .set("content-type", "application/json")
      .send("not json");
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("bad_signature");
  });

  it("enqueues finalize for a known step and answers 200", async () => {
    await submittedStep("req-abc");
    const res = await request(app)
      .post("/api/webhooks/vendor")
      .set("content-type", "application/json")
      .send(JSON.stringify({ request_id: "req-abc", status: "OK" }));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ outcome: "enqueued" });
    expect(finalizeQ).toHaveLength(1);
  });

  it("answers 200 for an unknown request id without enqueueing", async () => {
    const res = await request(app)
      .post("/api/webhooks/vendor")
      .set("content-type", "application/json")
      .send(JSON.stringify({ request_id: "stranger", status: "OK" }));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ outcome: "unknown" });
    expect(finalizeQ).toHaveLength(0);
  });

  it("is served before express.json — the body reaches the provider as raw bytes", async () => {
    await submittedStep("req-raw");
    const raw = '{"request_id":"req-raw",   "status":"OK"}';
    const res = await request(app)
      .post("/api/webhooks/vendor")
      .set("content-type", "application/json")
      .send(raw);
    expect(res.status).toBe(200);
    expect(res.body.outcome).toBe("enqueued");
  });
});
