import { jest } from "@jest/globals";
import { Types } from "mongoose";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { stripe } from "../../src/billing/stripe.js";
import { type FinalizeJob, setQueuesForTest } from "../../src/config/queues.js";
import { LedgerEntry } from "../../src/creditLedger/model.js";
import { VideoJob } from "../../src/renderJobs/model.js";
import { RenderStep } from "../../src/renderSteps/model.js";
import { User } from "../../src/users/model.js";
import { FakeProvider } from "../../src/video/fake.js";
import { setProvider } from "../../src/video/index.js";
import { fund } from "../setup/credits.js";
import { useMongo } from "../setup/mongo.js";

process.env.STRIPE_SECRET_KEY = "sk_test_unused";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";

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

describe("POST /api/webhooks/stripe", () => {
  const userId = new Types.ObjectId();

  function checkoutCompleted(session: Record<string, unknown> = {}): string {
    return JSON.stringify({
      id: "evt_test",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_test",
          payment_status: "paid",
          client_reference_id: userId.toHexString(),
          metadata: { packId: "starter", credits: "40" },
          ...session,
        },
      },
    });
  }

  function deliver(payload: string, secret = "whsec_test") {
    const signature = stripe().webhooks.generateTestHeaderString({ payload, secret });
    return request(app)
      .post("/api/webhooks/stripe")
      .set("content-type", "application/json")
      .set("stripe-signature", signature)
      .send(payload);
  }

  async function credited() {
    const user = await User.findById(userId).orFail().exec();
    return { balance: user.creditBalance, rows: await LedgerEntry.countDocuments({ userId }) };
  }

  beforeEach(async () => {
    await LedgerEntry.init();
    await fund(userId, 0);
  });

  afterEach(() => jest.restoreAllMocks());

  it("credits a paid checkout once, even when Stripe delivers it twice", async () => {
    await deliver(checkoutCompleted()).expect(200);
    await deliver(checkoutCompleted()).expect(200);
    expect(await credited()).toEqual({ balance: 40, rows: 1 });
  });

  it("answers 500 for our paid checkout with no user, so Stripe retries", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    await deliver(checkoutCompleted({ client_reference_id: null })).expect(500);
    expect(await LedgerEntry.countDocuments()).toBe(0);
  });

  it("answers 200 for a checkout this app did not open, without crediting", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => {});
    await deliver(checkoutCompleted({ metadata: {} })).expect(200);
    expect(await credited()).toEqual({ balance: 0, rows: 0 });
  });

  it("refuses a bad signature with 401 and credits nothing", async () => {
    const res = await deliver(checkoutCompleted(), "whsec_wrong");
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("bad_signature");
    expect(await credited()).toEqual({ balance: 0, rows: 0 });
  });

  it("answers 200 for an unpaid checkout without crediting", async () => {
    await deliver(checkoutCompleted({ payment_status: "unpaid" })).expect(200);
    expect(await credited()).toEqual({ balance: 0, rows: 0 });
  });
});
