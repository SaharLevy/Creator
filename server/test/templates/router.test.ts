import request from "supertest";
import { createApp } from "../../src/app.js";
import { Repo as TemplateRepo } from "../../src/templates/repo.js";
import type { TemplateData } from "../../src/templates/types.js";
import { useMongo } from "../setup/mongo.js";

process.env.SESSION_SECRET = "test-secret";

useMongo();

const app = createApp();

function makeTemplate(slug: string, status: TemplateData["status"]) {
  return TemplateRepo.create({
    slug,
    title: `Template ${slug}`,
    version: 1,
    occasions: ["christmas"],
    sourceVideoKey: `templates/${slug}/source.mp4`,
    previewKey: `templates/${slug}/preview.mp4`,
    status,
    costCredits: 10,
    durationSeconds: 3,
    resolution: "720p",
    aspectRatio: "9:16",
    seed: 42,
    audio: true,
    fieldSchema: [
      {
        key: "name",
        label: "Name",
        kind: "overlay",
        inputType: "text",
        maxLength: 40,
        required: true,
      },
    ],
    pipeline: [
      { type: "edit", promptTemplate: "Edit Video 1: secret prompt" },
      {
        type: "ffmpeg",
        overlayDefaults: {
          font: "playfair",
          color: "#F5E6C8",
          position: "lower-third",
          fadeInAt: 1,
        },
      },
    ],
  });
}

describe("GET /api/templates", () => {
  it("lists only live templates and strips pipeline and sourceVideoKey", async () => {
    await makeTemplate("santa", "live");
    await makeTemplate("draft-one", "draft");
    await makeTemplate("old-one", "retired");
    const res = await request(app).get("/api/templates");
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    const [santa] = res.body as Array<Record<string, unknown>>;
    expect(santa).toMatchObject({
      slug: "santa",
      title: "Template santa",
      status: "live",
      costCredits: 10,
      durationSeconds: 3,
      previewKey: "templates/santa/preview.mp4",
    });
    expect(santa?.fieldSchema).toEqual([
      {
        key: "name",
        label: "Name",
        kind: "overlay",
        inputType: "text",
        maxLength: 40,
        required: true,
      },
    ]);
    expect(santa).not.toHaveProperty("pipeline");
    expect(santa).not.toHaveProperty("sourceVideoKey");
    expect(JSON.stringify(res.body)).not.toContain("secret prompt");
  });

  it("answers an empty list when nothing is live", async () => {
    await makeTemplate("draft-one", "draft");
    const res = await request(app).get("/api/templates");
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
});

describe("GET /api/templates/:slug", () => {
  it("returns a live template by slug without its recipe", async () => {
    await makeTemplate("santa", "live");
    const res = await request(app).get("/api/templates/santa");
    expect(res.status).toBe(200);
    expect(res.body.slug).toBe("santa");
    expect(res.body).not.toHaveProperty("pipeline");
    expect(res.body).not.toHaveProperty("sourceVideoKey");
  });

  it("answers 404 template_not_found for a draft", async () => {
    await makeTemplate("wip", "draft");
    const res = await request(app).get("/api/templates/wip");
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("template_not_found");
  });

  it("answers 404 template_not_found for an unknown slug", async () => {
    const res = await request(app).get("/api/templates/nope");
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("template_not_found");
  });
});
