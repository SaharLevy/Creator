import { createHash, generateKeyPairSync, type KeyObject, sign } from "node:crypto";
import { jest } from "@jest/globals";
import { FalProvider } from "../../src/video/fal.js";
import type { EditRequest, SheetRequest } from "../../src/video/provider.js";

/**
 * The signature scheme is reproduced locally: an Ed25519 key pair stands in
 * for fal's, and `fetch` is stubbed so the JWKS lookup returns its public
 * half. Nothing here touches the network or a vendor.
 */
function makeKeys(): { privateKey: KeyObject; jwk: Record<string, unknown> } {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const jwk = publicKey.export({ format: "jwk" }) as Record<string, unknown>;
  return { privateKey, jwk: { ...jwk, kid: "test-key", use: "sig" } };
}

function signedHeaders(
  privateKey: KeyObject,
  body: Buffer,
  overrides: Partial<Record<string, string>> = {}
): Record<string, string> {
  const requestId = overrides["x-fal-webhook-request-id"] ?? "req-1";
  const userId = "user-1";
  const timestamp = overrides["x-fal-webhook-timestamp"] ?? String(Math.floor(Date.now() / 1000));
  const message = Buffer.from(
    [requestId, userId, timestamp, createHash("sha256").update(body).digest("hex")].join("\n")
  );
  return {
    "x-fal-webhook-request-id": requestId,
    "x-fal-webhook-user-id": userId,
    "x-fal-webhook-timestamp": timestamp,
    "x-fal-webhook-signature": sign(null, message, privateKey).toString("hex"),
    ...overrides,
  };
}

const edit: EditRequest = {
  sourceVideoUrl: "https://example.test/source.mp4",
  referenceImageUrls: ["a", "b", "c", "d"],
  prompt: "Edit Video 1.",
  durationSeconds: 15,
  resolution: "720p",
  aspectRatio: "9:16",
  audio: true,
  seed: 1,
};

const sheet: SheetRequest = {
  photoUrls: ["p1", "p2", "p3"],
  prompt: "four panels",
  size: { width: 3840, height: 2160 },
  quality: "high",
};

describe("FalProvider.verifyWebhook", () => {
  const { privateKey, jwk } = makeKeys();
  const realFetch = globalThis.fetch;
  let jwksFetches = 0;

  beforeEach(() => {
    jwksFetches = 0;
    globalThis.fetch = jest.fn(async () => {
      jwksFetches += 1;
      return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
    }) as typeof fetch;
  });

  afterAll(() => {
    globalThis.fetch = realFetch;
  });

  it("accepts a correctly signed delivery and reads the event", async () => {
    const provider = new FalProvider("key");
    const body = Buffer.from(JSON.stringify({ request_id: "req-1", status: "OK", payload: {} }));
    const event = await provider.verifyWebhook(body, signedHeaders(privateKey, body));
    expect(event).toEqual({ providerJobId: "req-1", ok: true, error: null });
  });

  it("reports a vendor-side failure as ok:false with the error", async () => {
    const provider = new FalProvider("key");
    const body = Buffer.from(
      JSON.stringify({ request_id: "req-2", status: "ERROR", error: "boom", payload: {} })
    );
    const event = await provider.verifyWebhook(
      body,
      signedHeaders(privateKey, body, { "x-fal-webhook-request-id": "req-2" })
    );
    expect(event).toEqual({ providerJobId: "req-2", ok: false, error: "boom" });
  });

  it("rejects a body that was altered after signing", async () => {
    const provider = new FalProvider("key");
    const body = Buffer.from(JSON.stringify({ request_id: "req-1", status: "OK" }));
    const headers = signedHeaders(privateKey, body);
    const tampered = Buffer.from(JSON.stringify({ request_id: "req-1", status: "ERROR" }));
    expect(await provider.verifyWebhook(tampered, headers)).toBeNull();
  });

  it("rejects a signature from a different key", async () => {
    const provider = new FalProvider("key");
    const other = makeKeys();
    const body = Buffer.from(JSON.stringify({ request_id: "req-1", status: "OK" }));
    expect(await provider.verifyWebhook(body, signedHeaders(other.privateKey, body))).toBeNull();
  });

  it("rejects a delivery older than five minutes", async () => {
    const provider = new FalProvider("key");
    const body = Buffer.from(JSON.stringify({ request_id: "req-1", status: "OK" }));
    const stale = String(Math.floor(Date.now() / 1000) - 600);
    const headers = signedHeaders(privateKey, body, { "x-fal-webhook-timestamp": stale });
    expect(await provider.verifyWebhook(body, headers)).toBeNull();
  });

  it("rejects a delivery with signature headers missing", async () => {
    const provider = new FalProvider("key");
    const body = Buffer.from("{}");
    expect(await provider.verifyWebhook(body, {})).toBeNull();
    expect(jwksFetches).toBe(0);
  });

  it("caches the JWKS across deliveries", async () => {
    const provider = new FalProvider("key");
    const body = Buffer.from(JSON.stringify({ request_id: "req-1", status: "OK" }));
    await provider.verifyWebhook(body, signedHeaders(privateKey, body));
    await provider.verifyWebhook(body, signedHeaders(privateKey, body));
    expect(jwksFetches).toBe(1);
  });
});

describe("FalProvider.estimateCostUsd", () => {
  const provider = new FalProvider("key");

  it("prices a render by output seconds at the resolution's rate", () => {
    expect(provider.estimateCostUsd(edit)).toBeCloseTo(2.1);
    expect(provider.estimateCostUsd({ ...edit, resolution: "1080p" })).toBeCloseTo(4.2);
  });

  it("prices a sheet by quality", () => {
    expect(provider.estimateCostUsd(sheet)).toBeCloseTo(0.14);
  });
});

describe("FalProvider input guards", () => {
  const provider = new FalProvider("key");

  it("refuses a render with no references before any vendor call", async () => {
    await expect(provider.submitEdit({ ...edit, referenceImageUrls: [] }, null)).rejects.toThrow(
      /reference images/
    );
  });

  it("refuses a non-integer or out-of-range duration", async () => {
    await expect(provider.submitEdit({ ...edit, durationSeconds: 15.02 }, null)).rejects.toThrow(
      /integer duration/
    );
    await expect(provider.submitEdit({ ...edit, durationSeconds: 31 }, null)).rejects.toThrow(
      /integer duration/
    );
  });

  it("refuses a sheet with no photos", async () => {
    await expect(provider.submitSheet({ ...sheet, photoUrls: [] }, null)).rejects.toThrow(/photos/);
  });
});
