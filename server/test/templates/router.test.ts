import { tmpdir } from "node:os";
import {
  aspectRatioSchema,
  fieldInputTypeSchema,
  fieldKindSchema,
  occasionSchema,
  overlayFontSchema,
  overlayPositionSchema,
  resolutionSchema,
  type TemplateStatus,
  templateListSchema,
  templateSchema,
  templateStatusSchema,
} from "@creator/shared";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { pipelineStepTypeSchema } from "../../src/renderSteps/model.js";
import { DiskStorage } from "../../src/storage/disk.js";
import { setStorage } from "../../src/storage/index.js";
import { Template } from "../../src/templates/model.js";
import type { NewTemplate } from "../../src/templates/types.js";
import { useMongo } from "../setup/mongo.js";

process.env.SESSION_SECRET = "test-secret-at-least-thirty-two-bytes";

useMongo();

const app = createApp();

beforeAll(() => setStorage(new DiskStorage(tmpdir(), null, "http://localhost/files")));
afterAll(() => setStorage(null));

function templateFields(slug: string, status: TemplateStatus): NewTemplate {
  return {
    slug,
    title: `Template ${slug}`,
    version: 1,
    occasions: [occasionSchema.enum.christmas],
    sourceVideoKey: `templates/${slug}/source.mp4`,
    previewKey: `templates/${slug}/preview.mp4`,
    posterKey: `templates/${slug}/poster.jpg`,
    status,
    costCredits: 10,
    durationSeconds: 15,
    resolution: resolutionSchema.enum["720p"],
    aspectRatio: aspectRatioSchema.enum["9:16"],
    seed: 42,
    audio: true,
    fieldSchema: [
      {
        key: "name",
        label: "Name",
        kind: fieldKindSchema.enum.overlay,
        inputType: fieldInputTypeSchema.enum.text,
        maxLength: 40,
        required: true,
      },
    ],
    pipeline: [
      { type: pipelineStepTypeSchema.enum.edit, promptTemplate: "Edit Video 1: secret prompt" },
      {
        type: pipelineStepTypeSchema.enum.ffmpeg,
        overlayDefaults: {
          lineFields: ["name"],
          font: overlayFontSchema.enum.playfair,
          color: "#F5E6C8",
          position: overlayPositionSchema.enum["lower-third"],
          showAt: 1,
        },
      },
    ],
  };
}

/** Takes `createdAt` so a newest-first test is not a race between inserts in the same millisecond. */
function makeTemplate(
  slug: string,
  status: TemplateStatus = templateStatusSchema.enum.live,
  createdAt = new Date()
) {
  return new Template({ ...templateFields(slug, status), createdAt }).save({ timestamps: false });
}

function slugs(body: unknown): string[] {
  return (body as Array<{ slug: string }>).map((t) => t.slug);
}

describe("GET /api/templates", () => {
  it("lists only live templates and strips pipeline and sourceVideoKey", async () => {
    await makeTemplate("santa");
    await makeTemplate("draft-one", templateStatusSchema.enum.draft);
    await makeTemplate("old-one", templateStatusSchema.enum.retired);
    const res = await request(app).get("/api/templates");
    expect(res.status).toBe(200);
    expect(templateListSchema.parse(res.body)).toHaveLength(1);
    const [santa] = res.body as Array<Record<string, unknown>>;
    expect(santa).toMatchObject({
      slug: "santa",
      title: "Template santa",
      status: "live",
      costCredits: 10,
      durationSeconds: 15,
      previewUrl: expect.stringMatching(/^http:\/\/localhost\/files\//),
      posterUrl: expect.stringMatching(/^http:\/\/localhost\/files\//),
      heroImageUrl: null,
    });
    expect(Object.keys(santa ?? {}).filter((k) => k.endsWith("Key"))).toEqual([]);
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
    await makeTemplate("draft-one", templateStatusSchema.enum.draft);
    const res = await request(app).get("/api/templates");
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it("pages newest first, honouring limit and page", async () => {
    const live = templateStatusSchema.enum.live;
    await makeTemplate("middle", live, new Date("2026-02-01T00:00:00Z"));
    await makeTemplate("newest", live, new Date("2026-03-01T00:00:00Z"));
    await makeTemplate("oldest", live, new Date("2026-01-01T00:00:00Z"));

    const first = await request(app).get("/api/templates?limit=2&page=1");
    expect(first.status).toBe(200);
    expect(slugs(first.body)).toEqual(["newest", "middle"]);

    const second = await request(app).get("/api/templates?limit=2&page=2");
    expect(second.status).toBe(200);
    expect(slugs(second.body)).toEqual(["oldest"]);

    const past = await request(app).get("/api/templates?limit=2&page=3");
    expect(past.status).toBe(200);
    expect(past.body).toEqual([]);
  });

  it.each([
    ["limit=0", "limit"],
    ["limit=101", "limit"],
    ["page=0", "page"],
  ])("answers 400 validation_failed with a details line for %s", async (query, field) => {
    const res = await request(app).get(`/api/templates?${query}`);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("validation_failed");
    expect(res.body.details).toEqual([expect.stringMatching(new RegExp(`^${field}: `))]);
  });
});

function makeFeatured(slug: string, status: TemplateStatus = templateStatusSchema.enum.live) {
  const heroImageKey = `templates/${slug}/hero.jpg`;
  return Template.create({ ...templateFields(slug, status), featured: true, heroImageKey });
}

describe("GET /api/templates/featured", () => {
  it("returns the live featured template with a signed hero URL", async () => {
    await makeTemplate("other");
    await makeFeatured("santa");
    const res = await request(app).get("/api/templates/featured");
    expect(res.status).toBe(200);
    expect(templateSchema.parse(res.body)).toMatchObject({
      slug: "santa",
      heroImageUrl: expect.stringMatching(/^http:\/\/localhost\/files\//),
    });
  });

  it("answers 404 template_not_found when the featured template is a draft", async () => {
    await makeFeatured("santa", templateStatusSchema.enum.draft);
    const res = await request(app).get("/api/templates/featured");
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("template_not_found");
  });

  it("rejects a second featured template", async () => {
    await Template.syncIndexes();
    await makeFeatured("santa");
    await expect(makeFeatured("elf")).rejects.toMatchObject({ code: 11000 });
  });

  it("rejects a featured template without a heroImageKey", async () => {
    const doc = new Template({
      ...templateFields("santa", templateStatusSchema.enum.live),
      featured: true,
    });
    await expect(doc.save()).rejects.toMatchObject({
      errors: { heroImageKey: { kind: "required" } },
    });
  });
});

describe("GET /api/templates/:slug", () => {
  it("returns a live template by slug without its recipe", async () => {
    await makeTemplate("santa");
    const res = await request(app).get("/api/templates/santa");
    expect(res.status).toBe(200);
    expect(templateSchema.parse(res.body).slug).toBe("santa");
    expect(res.body).not.toHaveProperty("pipeline");
    expect(res.body).not.toHaveProperty("sourceVideoKey");
  });

  it.each([
    ["a draft", templateStatusSchema.enum.draft],
    ["a retired template", templateStatusSchema.enum.retired],
    ["an unknown slug", null],
  ])("answers 404 template_not_found for %s", async (_label, status) => {
    if (status) await makeTemplate("santa", status);
    const res = await request(app).get("/api/templates/santa");
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("template_not_found");
  });
});
