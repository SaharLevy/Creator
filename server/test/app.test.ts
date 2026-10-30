import request from "supertest";
import { createApp } from "../src/app.js";

describe("createApp", () => {
  const env = { ...process.env };

  afterEach(() => {
    process.env = { ...env };
  });

  it.each(["production", "staging"])(
    "refuses to build without CLIENT_ORIGIN when NODE_ENV=%s",
    (env) => {
      process.env.NODE_ENV = env;
      delete process.env.CLIENT_ORIGIN;
      expect(() => createApp()).toThrow("CLIENT_ORIGIN is not set");
    }
  );

  it("lets the session cookie travel from the pinned client origin", async () => {
    process.env.CLIENT_ORIGIN = "https://app.example.com";
    const res = await request(createApp())
      .get("/api/health")
      .set("Origin", "https://app.example.com");
    expect(res.get("Access-Control-Allow-Origin")).toBe("https://app.example.com");
    expect(res.get("Access-Control-Allow-Credentials")).toBe("true");
  });
});
