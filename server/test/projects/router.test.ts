import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  aspectRatioSchema,
  characterConsent,
  errorCodeSchema,
  fieldInputTypeSchema,
  fieldKindSchema,
  moderationStatusSchema,
  occasionSchema,
  overlayFontSchema,
  overlayPositionSchema,
  projectListSchema,
  projectSchema,
  projectStatusSchema,
  publicProjectSchema,
  renderJobKindSchema,
  renderJobStatusResponseSchema,
  renderJobStatusSchema,
  resolutionSchema,
  type TemplateStatus,
  templateStatusSchema,
} from "@creator/shared";
import { jest } from "@jest/globals";
import { Types } from "mongoose";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { Repo as AssetRepo } from "../../src/assets/repo.js";
import { Repo as CharacterRepo } from "../../src/characters/repo.js";
import { type FinalizeJob, type RendersJob, setQueuesForTest } from "../../src/config/queues.js";
import { sheetStorageKeys } from "../../src/media/sheetSplit.js";
import { Manager as ProjectManager } from "../../src/projects/manager.js";
import { Project } from "../../src/projects/model.js";
import { Repo as ProjectRepo } from "../../src/projects/repo.js";
import type { ProjectDoc } from "../../src/projects/types.js";
import { RenderJob } from "../../src/renderJobs/model.js";
import { Repo as RenderJobRepo } from "../../src/renderJobs/repo.js";
import { pipelineStepTypeSchema } from "../../src/renderSteps/model.js";
import { DiskStorage } from "../../src/storage/disk.js";
import { setStorage } from "../../src/storage/index.js";
import { Repo as TemplateRepo } from "../../src/templates/repo.js";
import { User } from "../../src/users/model.js";
import { SESSION_COOKIE, signSession } from "../../src/utils/auth.js";
import { FakeProvider } from "../../src/video/fake.js";
import { setProvider } from "../../src/video/index.js";
import { useMongo } from "../setup/mongo.js";

/**
 * `/api/projects` and `/api/share` through the whole app: a real session
 * cookie, in-memory Mongo, disk storage in a temp folder with the dev file
 * route mounted, the fake vendor, and the queues as arrays. No job is
 * drained: a finished render is written directly (files, outputs, status).
 */
process.env.SESSION_SECRET = "test-secret-at-least-thirty-two-bytes";
process.env.PUBLIC_BASE_URL = "http://api.test";
process.env.ENABLE_DEV_DOWNLOAD = "true";

useMongo();

const app = createApp();
const UPLOAD_URL_BASE = "http://api.test/api/assets/upload/";
const FILE_URL_BASE = "http://api.test/api/projects/files/";
const MASTER = Buffer.from("master-bytes");
const EXPORT = Buffer.from("export-bytes");
const POSTER = Buffer.from("poster-bytes");

const rendersQ: RendersJob[] = [];
const finalizeQ: FinalizeJob[] = [];
const reExportQ: FinalizeJob[] = [];
let dir: string;
let storage: DiskStorage;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "creator-projects-router-"));
});

beforeEach(() => {
  rmSync(join(dir, "storage"), { recursive: true, force: true });
  storage = new DiskStorage(join(dir, "storage"), UPLOAD_URL_BASE, FILE_URL_BASE);
  setStorage(storage);
  setProvider(new FakeProvider());
  rendersQ.length = 0;
  finalizeQ.length = 0;
  reExportQ.length = 0;
  setQueuesForTest({
    renders: { add: async (_n, payload) => rendersQ.push(payload) },
    finalize: { add: async (_n, payload) => finalizeQ.push(payload) },
    reExport: { add: async (_n, payload) => reExportQ.push(payload) },
  });
});

afterAll(() => {
  setProvider(null);
  setStorage(null);
  setQueuesForTest(null);
  rmSync(dir, { recursive: true, force: true });
});

/** A user and a cookie for them, without paying for a real password hash. */
async function signedIn(email = "noam@example.com") {
  const user = await User.create({ email, passwordHash: "unused", creditBalance: 100 });
  return { user, cookie: `${SESSION_COOKIE}=${await signSession(user._id)}` };
}

/** Two overlay lines: a required name and an optional short message. */
function makeTemplate(status: TemplateStatus = templateStatusSchema.enum.live) {
  return TemplateRepo.create({
    slug: "santa",
    title: "Santa",
    version: 1,
    occasions: [occasionSchema.enum.christmas],
    sourceVideoKey: "templates/santa/source.mp4",
    previewKey: "templates/santa/preview.mp4",
    posterKey: "templates/santa/poster.jpg",
    status,
    costCredits: 10,
    durationSeconds: 3,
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
      {
        key: "message",
        label: "Message",
        kind: fieldKindSchema.enum.overlay,
        inputType: fieldInputTypeSchema.enum.text,
        maxLength: 20,
        required: false,
      },
    ],
    pipeline: [
      {
        type: pipelineStepTypeSchema.enum.edit,
        promptTemplate:
          "Edit Video 1: the man is replaced by {{face:0}}. Everything else as in Video 1.",
      },
      {
        type: pipelineStepTypeSchema.enum.ffmpeg,
        overlayDefaults: {
          lineFields: ["name", "message"],
          font: overlayFontSchema.enum.playfair,
          color: "#F5E6C8",
          position: overlayPositionSchema.enum["lower-third"],
          showAt: 1,
        },
      },
    ],
  });
}

/** A character stored directly; `ready` writes its sheet keys instead of running a sheet job. */
async function makeCharacter(owner: Types.ObjectId, ready = true) {
  const assetIds: Types.ObjectId[] = [];
  for (let i = 0; i < 3; i += 1) {
    const asset = await AssetRepo.create({ userId: owner, storageKey: `uploads/${owner}/p${i}` });
    await AssetRepo.setModeration(asset._id, moderationStatusSchema.enum.ok);
    assetIds.push(asset._id);
  }
  const character = await CharacterRepo.create({
    userId: owner,
    label: "Me",
    assetIds,
    consent: { ...characterConsent, acceptedAt: new Date() },
  });
  if (ready) {
    await CharacterRepo.setSheet(
      character._id,
      sheetStorageKeys(character._id.toString(), 1).panels,
      1
    );
  }
  return character;
}

/** A draft project for `owner`, made through the manager so the snapshot is real. */
async function makeProject(owner: Types.ObjectId, readyCharacter = true) {
  const template = await makeTemplate();
  const character = await makeCharacter(owner, readyCharacter);
  return ProjectManager.create(owner, {
    templateId: template._id,
    characterIds: [character._id],
    fieldValues: { name: "Noam", message: "Merry Xmas" },
  });
}

/**
 * What a finished render leaves behind, written directly: the job the
 * render route made is marked completed, its master and the export and
 * poster are on disk, and the project points at them.
 */
async function finishRender(cookie: string, project: ProjectDoc) {
  const job = renderJobStatusResponseSchema.parse(
    (await render(cookie, project._id.toHexString())).body
  );
  const keys = {
    masterKey: `projects/${project._id}/${job.jobId}/master.mp4`,
    exportKey: `projects/${project._id}/${job.jobId}/export.mp4`,
    posterKey: `projects/${project._id}/${job.jobId}/poster.jpg`,
  };
  await storage.putBytes(keys.masterKey, MASTER, "video/mp4");
  await storage.putBytes(keys.exportKey, EXPORT, "video/mp4");
  await storage.putBytes(keys.posterKey, POSTER, "image/jpeg");
  await ProjectRepo.setOutputs(project._id, new Types.ObjectId(job.jobId), keys, {
    fieldValues: project.fieldValues,
    overlayConfig: project.overlayConfig ?? null,
  });
  await RenderJobRepo.markCompleted(new Types.ObjectId(job.jobId), {
    billableUnits: null,
    estimatedCostUsd: null,
  });
  await ProjectRepo.setStatus(project._id, projectStatusSchema.enum.complete);
  return { jobId: job.jobId, ...keys };
}

function list(cookie: string, query = "") {
  return request(app).get(`/api/projects${query}`).set("Cookie", cookie);
}

function create(cookie: string, body: object) {
  return request(app).post("/api/projects").set("Cookie", cookie).send(body);
}

function findById(cookie: string, id: string) {
  return request(app).get(`/api/projects/${id}`).set("Cookie", cookie);
}

function updateFieldValues(cookie: string, id: string, fieldValues: Record<string, string>) {
  return request(app).patch(`/api/projects/${id}`).set("Cookie", cookie).send({ fieldValues });
}

function render(cookie: string, id: string) {
  return request(app).post(`/api/projects/${id}/render`).set("Cookie", cookie);
}

function status(cookie: string, id: string) {
  return request(app).get(`/api/projects/${id}/status`).set("Cookie", cookie);
}

function download(cookie: string, id: string) {
  return request(app).get(`/api/projects/${id}/download`).set("Cookie", cookie);
}

function deleteProject(cookie: string, id: string) {
  return request(app).delete(`/api/projects/${id}`).set("Cookie", cookie);
}

function share(slug: string) {
  return request(app).get(`/api/share/${slug}`);
}

/** GETs a signed browser URL with no cookie, as a browser or `<video>` tag would, keeping the bytes. */
function fetchFile(url: string, target = app) {
  return request(target)
    .get(new URL(url).pathname)
    .buffer(true)
    .parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => done(null, Buffer.concat(chunks)));
    });
}

const verbs = {
  GET: (path: string) => request(app).get(path),
  POST: (path: string) => request(app).post(path),
  PATCH: (path: string) =>
    request(app)
      .patch(path)
      .send({ fieldValues: { name: "Mine now" } }),
  DELETE: (path: string) => request(app).delete(path),
};

/** Every route that takes a project id, by method and the path after `/api/projects/:id`. */
const idRoutes: Array<[keyof typeof verbs, string]> = [
  ["GET", ""],
  ["PATCH", ""],
  ["POST", "/render"],
  ["GET", "/status"],
  ["GET", "/download"],
  ["DELETE", ""],
];

describe("without a session", () => {
  const id = new Types.ObjectId().toHexString();

  it.each([
    ["GET", "/api/projects"],
    ["POST", "/api/projects"],
    ...idRoutes.map(([method, suffix]) => [method, `/api/projects/${id}${suffix}`]),
  ])("answers %s %s with 401 unauthorized", async (method, path) => {
    const res = await verbs[method as keyof typeof verbs](path);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe(errorCodeSchema.enum.unauthorized);
  });
});

describe("routes that take a project id", () => {
  it.each(idRoutes)(
    "answers %s on another user's project with the same 404 as a missing one",
    async (method, suffix) => {
      const owner = await signedIn("owner@example.com");
      const other = await signedIn("other@example.com");
      const project = await makeProject(owner.user._id);
      const call = (id: string) =>
        verbs[method](`/api/projects/${id}${suffix}`).set("Cookie", other.cookie);

      const theirs = await call(project._id.toHexString());
      const missing = await call(new Types.ObjectId().toHexString());
      expect(theirs.status).toBe(404);
      expect(theirs.body.code).toBe(errorCodeSchema.enum.project_not_found);
      expect(missing.status).toBe(404);
      expect(missing.body.code).toBe(theirs.body.code);
      const row = await Project.findById(project._id).orFail();
      expect(row.status).toBe(projectStatusSchema.enum.draft);
      expect(Object.fromEntries(row.fieldValues)).toEqual({ name: "Noam", message: "Merry Xmas" });
      expect(rendersQ).toEqual([]);
    }
  );

  it.each(idRoutes)(
    "answers %s%s with 400 validation_failed and an id details line for a bad ObjectId",
    async (method, suffix) => {
      const { cookie } = await signedIn();
      const res = await verbs[method](`/api/projects/not-an-id${suffix}`).set("Cookie", cookie);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(errorCodeSchema.enum.validation_failed);
      expect(res.body.details).toEqual([expect.stringMatching(/^id: /)]);
    }
  );
});

describe("GET /api/projects", () => {
  it("pages newest first over the caller's projects only", async () => {
    const { user, cookie } = await signedIn();
    const other = await signedIn("other@example.com");
    const template = await makeTemplate();
    const character = await makeCharacter(user._id);
    const base = Date.now() - 60_000;
    for (const [i, name] of ["one", "two", "three"].entries()) {
      const project = await ProjectManager.create(user._id, {
        templateId: template._id,
        characterIds: [character._id],
        fieldValues: { name },
      });
      await Project.updateOne(
        { _id: project._id },
        { createdAt: new Date(base + i * 1000) },
        { timestamps: false }
      );
    }
    const theirCharacter = await makeCharacter(other.user._id);
    await ProjectManager.create(other.user._id, {
      templateId: template._id,
      characterIds: [theirCharacter._id],
      fieldValues: { name: "theirs" },
    });

    const first = await list(cookie, "?page=1&limit=2");
    const second = await list(cookie, "?page=2&limit=2");
    expect(first.status).toBe(200);
    const names = (body: unknown) => projectListSchema.parse(body).map((p) => p.fieldValues.name);
    expect(names(first.body)).toEqual(["three", "two"]);
    expect(names(second.body)).toEqual(["one"]);
  });

  it("answers 400 validation_failed with a limit details line over the page cap", async () => {
    const { cookie } = await signedIn();
    const res = await list(cookie, "?limit=500");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.validation_failed);
    expect(res.body.details).toEqual([expect.stringMatching(/^limit: /)]);
  });
});

describe("POST /api/projects", () => {
  it("answers 201 with a draft project, no storage keys, and a slug built from the name", async () => {
    const { user, cookie } = await signedIn();
    const template = await makeTemplate();
    const character = await makeCharacter(user._id);
    const res = await create(cookie, {
      templateId: template._id.toHexString(),
      characterIds: [character._id.toHexString()],
      fieldValues: { name: "Noam Levi" },
    });
    expect(res.status).toBe(201);
    for (const key of ["masterKey", "exportKey", "posterKey", "pipelineSnapshot"]) {
      expect(res.body).not.toHaveProperty(key);
    }
    expect(projectSchema.parse(res.body)).toMatchObject({
      userId: user._id.toHexString(),
      templateId: template._id.toHexString(),
      templateVersion: 1,
      characterIds: [character._id.toHexString()],
      fieldValues: { name: "Noam Levi" },
      overlayConfig: null,
      posterUrl: null,
      status: projectStatusSchema.enum.draft,
      failureCode: null,
    });
    expect(res.body.shareSlug).toMatch(/^noam-levi-[0-9a-f]{16}$/);
    expect(await Project.countDocuments()).toBe(1);
  });

  it("answers 404 template_not_found for a retired template", async () => {
    const { user, cookie } = await signedIn();
    const template = await makeTemplate(templateStatusSchema.enum.retired);
    const character = await makeCharacter(user._id);
    const res = await create(cookie, {
      templateId: template._id.toHexString(),
      characterIds: [character._id.toHexString()],
      fieldValues: { name: "Noam" },
    });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe(errorCodeSchema.enum.template_not_found);
    expect(await Project.countDocuments()).toBe(0);
  });

  it("answers 404 character_not_found for another user's character", async () => {
    const { cookie } = await signedIn();
    const other = await signedIn("other@example.com");
    const template = await makeTemplate();
    const theirs = await makeCharacter(other.user._id);
    const res = await create(cookie, {
      templateId: template._id.toHexString(),
      characterIds: [theirs._id.toHexString()],
      fieldValues: { name: "Noam" },
    });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe(errorCodeSchema.enum.character_not_found);
    expect(await Project.countDocuments()).toBe(0);
  });

  it("answers 400 field_required with a details line when a required field is missing", async () => {
    const { user, cookie } = await signedIn();
    const template = await makeTemplate();
    const character = await makeCharacter(user._id);
    const res = await create(cookie, {
      templateId: template._id.toHexString(),
      characterIds: [character._id.toHexString()],
      fieldValues: { message: "Hi" },
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.field_required);
    expect(res.body.details).toEqual(["name: required"]);
    expect(await Project.countDocuments()).toBe(0);
  });

  it("answers 400 field_too_long with a details line for an answer over its maxLength", async () => {
    const { user, cookie } = await signedIn();
    const template = await makeTemplate();
    const character = await makeCharacter(user._id);
    const res = await create(cookie, {
      templateId: template._id.toHexString(),
      characterIds: [character._id.toHexString()],
      fieldValues: { name: "Noam", message: "x".repeat(21) },
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.field_too_long);
    expect(res.body.details).toEqual(["message: at most 20 characters"]);
    expect(await Project.countDocuments()).toBe(0);
  });

  it("answers 400 field_unknown for a key the template doesn't name", async () => {
    const { user, cookie } = await signedIn();
    const template = await makeTemplate();
    const character = await makeCharacter(user._id);
    const res = await create(cookie, {
      templateId: template._id.toHexString(),
      characterIds: [character._id.toHexString()],
      fieldValues: { name: "Noam", extra: "x" },
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.field_unknown);
    expect(res.body.details).toEqual(["extra: not a field of this template"]);
    expect(await Project.countDocuments()).toBe(0);
  });

  it("answers 400 validation_failed with a characterIds details line for no characters", async () => {
    const { cookie } = await signedIn();
    const template = await makeTemplate();
    const res = await create(cookie, {
      templateId: template._id.toHexString(),
      characterIds: [],
      fieldValues: { name: "Noam" },
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.validation_failed);
    expect(res.body.details).toEqual([expect.stringMatching(/^characterIds: /)]);
  });
});

describe("GET /api/projects/:id", () => {
  it("answers 200 with posterUrl and videoUrl null before the first render", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    const res = await findById(cookie, project._id.toHexString());
    expect(res.status).toBe(200);
    expect(projectSchema.parse(res.body)).toMatchObject({
      _id: project._id.toHexString(),
      posterUrl: null,
      videoUrl: null,
    });
  });

  it("answers with poster and video URLs the dev file route serves once the render finished", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    await finishRender(cookie, project);
    const res = await findById(cookie, project._id.toHexString());
    expect(res.status).toBe(200);
    const { posterUrl, videoUrl, status: projectStatus } = projectSchema.parse(res.body);
    expect(projectStatus).toBe(projectStatusSchema.enum.complete);
    expect(posterUrl?.startsWith(FILE_URL_BASE)).toBe(true);
    const poster = await fetchFile(posterUrl ?? "");
    expect(poster.status).toBe(200);
    expect(poster.body).toEqual(POSTER);
    expect(videoUrl?.startsWith(FILE_URL_BASE)).toBe(true);
    expect((await fetchFile(videoUrl ?? "")).body).toEqual(EXPORT);
  });
});

describe("PATCH /api/projects/:id", () => {
  it("answers 200 with the new answers and stores them", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    const res = await updateFieldValues(cookie, project._id.toHexString(), { name: "Dana" });
    expect(res.status).toBe(200);
    expect(projectSchema.parse(res.body).fieldValues).toEqual({ name: "Dana" });
    const row = await Project.findById(project._id).orFail();
    expect(Object.fromEntries(row.fieldValues)).toEqual({ name: "Dana" });
  });

  it("still edits after a failed first render, since no master was made", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    await ProjectRepo.setStatus(project._id, projectStatusSchema.enum.failed);
    const res = await updateFieldValues(cookie, project._id.toHexString(), { name: "Dana" });
    expect(res.status).toBe(200);
    expect(projectSchema.parse(res.body).fieldValues).toEqual({ name: "Dana" });
  });

  it("answers 409 project_rendered once a master exists, and keeps the old answers", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    await finishRender(cookie, project);
    const res = await updateFieldValues(cookie, project._id.toHexString(), { name: "Dana" });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe(errorCodeSchema.enum.project_rendered);
    const row = await Project.findById(project._id).orFail();
    expect(row.fieldValues.get("name")).toBe("Noam");
  });

  it("answers 409 render_in_progress while the first render runs", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    await render(cookie, project._id.toHexString());
    const res = await updateFieldValues(cookie, project._id.toHexString(), { name: "Dana" });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe(errorCodeSchema.enum.render_in_progress);
    const row = await Project.findById(project._id).orFail();
    expect(row.fieldValues.get("name")).toBe("Noam");
  });

  it("answers 400 field_required when the answers drop a required field", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    const res = await updateFieldValues(cookie, project._id.toHexString(), { message: "Hi" });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.field_required);
    expect(res.body.details).toEqual(["name: required"]);
  });

  it("checks the answers against the fields the project was made with, not the template's current ones", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    await TemplateRepo.findById(project.templateId).then((template) => {
      template.fieldSchema.splice(1, 1);
      return template.save();
    });
    const res = await updateFieldValues(cookie, project._id.toHexString(), {
      name: "Dana",
      message: "Hi",
    });
    expect(res.status).toBe(200);
    expect(projectSchema.parse(res.body).fieldValues).toEqual({ name: "Dana", message: "Hi" });
  });

  it("answers 400 field_too_long for an answer over its maxLength", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    const res = await updateFieldValues(cookie, project._id.toHexString(), {
      name: "Noam",
      message: "x".repeat(21),
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.field_too_long);
  });

  it.each(["a.b", "$set"])(
    "answers 400 field_unknown, not a 500, for the Mongo-unsafe key %s",
    async (key) => {
      const { user, cookie } = await signedIn();
      const project = await makeProject(user._id);
      const res = await updateFieldValues(cookie, project._id.toHexString(), {
        name: "Noam",
        [key]: "x",
      });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(errorCodeSchema.enum.field_unknown);
    }
  );

  it("answers 400 validation_failed with a fieldValues details line without answers", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    const res = await request(app)
      .patch(`/api/projects/${project._id}`)
      .set("Cookie", cookie)
      .send({});
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.validation_failed);
    expect(res.body.details).toEqual([expect.stringMatching(/^fieldValues: /)]);
  });
});

describe("POST /api/projects/:id/render", () => {
  it("answers 202 with the queued job's status, queues it, and marks the project rendering", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    const res = await render(cookie, project._id.toHexString());
    expect(res.status).toBe(202);
    const job = renderJobStatusResponseSchema.parse(res.body);
    expect(job).toMatchObject({
      kind: renderJobKindSchema.enum.render,
      status: renderJobStatusSchema.enum.queued,
      failureCode: null,
      startedAt: null,
      finishedAt: null,
    });
    expect(res.body).not.toHaveProperty("failureDetail");
    expect(rendersQ).toEqual([{ jobId: job.jobId }]);
    expect(await RenderJob.countDocuments({ projectId: project._id })).toBe(1);
    expect((await Project.findById(project._id))?.status).toBe(projectStatusSchema.enum.rendering);
  });

  it("answers 409 character_not_ready when the character's sheet isn't made", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id, false);
    const res = await render(cookie, project._id.toHexString());
    expect(res.status).toBe(409);
    expect(res.body.code).toBe(errorCodeSchema.enum.character_not_ready);
    expect(await RenderJob.countDocuments({ projectId: project._id })).toBe(0);
    expect((await Project.findById(project._id))?.status).toBe(projectStatusSchema.enum.draft);
    expect(rendersQ).toEqual([]);
  });

  it("answers a second click with 409 render_in_progress and makes no second job", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    await render(cookie, project._id.toHexString());
    const again = await render(cookie, project._id.toHexString());
    expect(again.status).toBe(409);
    expect(again.body.code).toBe(errorCodeSchema.enum.render_in_progress);
    expect(await RenderJob.countDocuments({ projectId: project._id })).toBe(1);
    expect(rendersQ).toHaveLength(1);
  });
});

describe("GET /api/projects/:id/status", () => {
  it("answers 404 render_job_not_found before the first render", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    const res = await status(cookie, project._id.toHexString());
    expect(res.status).toBe(404);
    expect(res.body.code).toBe(errorCodeSchema.enum.render_job_not_found);
  });

  it("answers 200 with the job the render started", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    const started = await render(cookie, project._id.toHexString());
    const res = await status(cookie, project._id.toHexString());
    expect(res.status).toBe(200);
    expect(renderJobStatusResponseSchema.parse(res.body)).toEqual(
      renderJobStatusResponseSchema.parse(started.body)
    );
  });

  it("answers with the newest job once the project rendered twice", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    const first = await finishRender(cookie, project);
    await RenderJob.updateOne(
      { _id: new Types.ObjectId(first.jobId) },
      { createdAt: new Date(Date.now() - 60_000) },
      { timestamps: false }
    );
    const second = renderJobStatusResponseSchema.parse(
      (await render(cookie, project._id.toHexString())).body
    );
    const res = await status(cookie, project._id.toHexString());
    expect(res.status).toBe(200);
    expect(renderJobStatusResponseSchema.parse(res.body)).toMatchObject({
      jobId: second.jobId,
      status: renderJobStatusSchema.enum.queued,
    });
  });
});

describe("GET /api/projects/:id/download", () => {
  it("answers 404 export_not_ready before the export exists", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    const res = await download(cookie, project._id.toHexString());
    expect(res.status).toBe(404);
    expect(res.body.code).toBe(errorCodeSchema.enum.export_not_ready);
  });

  it("redirects 302 to a file token URL that the dev route serves without a cookie", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    await finishRender(cookie, project);
    const res = await download(cookie, project._id.toHexString());
    expect(res.status).toBe(302);
    const location = res.headers.location ?? "";
    expect(location.startsWith(FILE_URL_BASE)).toBe(true);

    const file = await fetchFile(location);
    expect(file.status).toBe(200);
    expect(file.headers["content-type"]).toMatch(/^video\/mp4/);
    expect(file.body).toEqual(EXPORT);
  });
});

describe("DELETE /api/projects/:id", () => {
  it("answers 204, removes master, export and poster from disk, and the row", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    const keys = await finishRender(cookie, project);
    const id = project._id.toHexString();

    const res = await deleteProject(cookie, id);
    expect(res.status).toBe(204);
    for (const key of [keys.masterKey, keys.exportKey, keys.posterKey]) {
      expect(await storage.exists(key)).toBe(false);
    }
    expect(await Project.findById(project._id)).toBeNull();
    const again = await findById(cookie, id);
    expect(again.status).toBe(404);
    expect(again.body.code).toBe(errorCodeSchema.enum.project_not_found);
    expect((await share(project.shareSlug)).status).toBe(404);
    const polled = await status(cookie, id);
    expect(polled.status).toBe(404);
    expect(polled.body.code).toBe(errorCodeSchema.enum.project_not_found);
  });

  it("answers 204 for a draft that never rendered", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    const res = await deleteProject(cookie, project._id.toHexString());
    expect(res.status).toBe(204);
    expect(await Project.countDocuments()).toBe(0);
  });

  it("answers 409 render_in_progress while rendering, and keeps the row and files", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    const keys = await finishRender(cookie, project);
    await Project.updateOne({ _id: project._id }, { status: projectStatusSchema.enum.rendering });

    const res = await deleteProject(cookie, project._id.toHexString());
    expect(res.status).toBe(409);
    expect(res.body.code).toBe(errorCodeSchema.enum.render_in_progress);
    const row = await Project.findById(project._id).orFail();
    expect(row.exportKey).toBe(keys.exportKey);
    for (const key of [keys.masterKey, keys.exportKey, keys.posterKey]) {
      expect(await storage.exists(key)).toBe(true);
    }
  });
});

describe("GET /api/share/:slug", () => {
  it("answers 404 project_not_found before the export exists, like an unknown slug", async () => {
    const { user } = await signedIn();
    const project = await makeProject(user._id);
    const draft = await share(project.shareSlug);
    const unknown = await share("nobody-0123456789abcdef");
    expect(draft.status).toBe(404);
    expect(draft.body.code).toBe(errorCodeSchema.enum.project_not_found);
    expect(unknown.status).toBe(404);
    expect(unknown.body.code).toBe(draft.body.code);
  });

  it("answers 200 without a session, with the lines and signed URLs the dev route serves", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    await finishRender(cookie, project);

    const res = await share(project.shareSlug);
    expect(res.status).toBe(200);
    const page = publicProjectSchema.parse(res.body);
    expect(page).toMatchObject({
      shareSlug: project.shareSlug,
      templateTitle: "Santa",
      line1: "Noam",
      line2: "Merry Xmas",
    });
    expect(page.videoUrl.startsWith(FILE_URL_BASE)).toBe(true);
    expect(page.posterUrl.startsWith(FILE_URL_BASE)).toBe(true);
    expect((await fetchFile(page.videoUrl)).body).toEqual(EXPORT);
    expect((await fetchFile(page.posterUrl)).body).toEqual(POSTER);
  });

  it("stays up while a re-render runs, since a sent link must keep working", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    await finishRender(cookie, project);
    await Project.updateOne({ _id: project._id }, { status: projectStatusSchema.enum.rendering });
    const res = await share(project.shareSlug);
    expect(res.status).toBe(200);
    expect(publicProjectSchema.parse(res.body).line1).toBe("Noam");
  });

  it("answers 400 validation_failed with a slug details line for an overlong slug", async () => {
    const res = await share("x".repeat(101));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(errorCodeSchema.enum.validation_failed);
    expect(res.body.details).toEqual([expect.stringMatching(/^slug: /)]);
  });
});

describe("GET /api/projects/files/:token", () => {
  it("answers 403 forbidden for a forged token", async () => {
    const res = await fetchFile(`${FILE_URL_BASE}not.a.token`);
    expect(res.status).toBe(403);
    expect(JSON.parse(res.body.toString()).code).toBe(errorCodeSchema.enum.forbidden);
  });

  it("answers 403 forbidden once the file the token names is deleted", async () => {
    await storage.putBytes("projects/p/export.mp4", EXPORT, "video/mp4");
    const url = await storage.signedBrowserUrl("projects/p/export.mp4", 60);
    await storage.delete("projects/p/export.mp4");
    const res = await fetchFile(url);
    expect(res.status).toBe(403);
    expect(JSON.parse(res.body.toString()).code).toBe(errorCodeSchema.enum.forbidden);
  });

  it("is not mounted without ENABLE_DEV_DOWNLOAD, so the GET hits requireAuth", async () => {
    delete process.env.ENABLE_DEV_DOWNLOAD;
    const prodApp = createApp();
    process.env.ENABLE_DEV_DOWNLOAD = "true";
    await storage.putBytes("projects/p/export.mp4", EXPORT, "video/mp4");
    const url = await storage.signedBrowserUrl("projects/p/export.mp4", 60);

    const res = await fetchFile(url, prodApp);
    expect(res.status).toBe(401);
    expect(res.body).not.toEqual(EXPORT);
  });

  /**
   * The default dev root is `server/.storage`, and `res.sendFile` refuses a
   * dot-prefixed segment unless told otherwise.
   */
  it("serves a file when the storage root is a dot folder, like the default .storage", async () => {
    const dotRoot = join(dir, ".storage");
    mkdirSync(dotRoot, { recursive: true });
    const dotStorage = new DiskStorage(dotRoot, UPLOAD_URL_BASE, FILE_URL_BASE);
    setStorage(dotStorage);
    await dotStorage.putBytes("projects/p/export.mp4", EXPORT, "video/mp4");
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    const res = await fetchFile(await dotStorage.signedBrowserUrl("projects/p/export.mp4", 60));
    log.mockRestore();
    rmSync(dotRoot, { recursive: true, force: true });
    expect(res.status).toBe(200);
    expect(res.body).toEqual(EXPORT);
  });
});

describe("PATCH /:id/overlay and the answers a render carries", () => {
  const look = {
    font: overlayFontSchema.enum.playfair,
    color: "#FFFFFF",
    position: overlayPositionSchema.enum.centre,
    showAt: 2,
  };

  function updateOverlay(cookie: string, id: string, body: object) {
    return request(app).patch(`/api/projects/${id}/overlay`).set("Cookie", cookie).send(body);
  }

  it("holds the look and the words of a rendered project as pending and queues one redraw", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    await finishRender(cookie, project);

    const res = await updateOverlay(cookie, project._id.toHexString(), {
      overlayConfig: look,
      fieldValues: { name: "Noa", message: "Merry Xmas" },
    });

    expect(res.status).toBe(200);
    const body = projectSchema.parse(res.body);
    expect(body.status).toBe(projectStatusSchema.enum.rendering);
    expect(body.overlayConfig).toBeNull();
    expect(body.fieldValues.name).toBe(project.fieldValues.get("name"));
    const row = await Project.findById(project._id).orFail();
    expect(row.pending?.overlayConfig?.font).toBe(look.font);
    expect(row.pending?.fieldValues?.get("name")).toBe("Noa");
    expect(reExportQ).toHaveLength(1);
    expect(await RenderJob.countDocuments({ projectId: project._id })).toBe(2);
  });

  it("refuses a changed diegetic field with 409, and saves it through a paid render", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    const id = project._id.toHexString();
    await finishRender(cookie, project);
    await Project.updateOne(
      { _id: project._id },
      { "pipelineSnapshot.fieldSchema.1.kind": fieldKindSchema.enum.diegetic }
    );
    const answers = { name: "Noam", message: "New sign" };

    const free = await updateOverlay(cookie, id, { overlayConfig: look, fieldValues: answers });

    expect(free.status).toBe(409);
    expect(free.body.code).toBe(errorCodeSchema.enum.diegetic_change);
    expect(free.body.details).toEqual(["message: part of the video"]);
    const untouched = await Project.findById(project._id).orFail();
    expect(untouched.fieldValues.get("message")).toBe("Merry Xmas");
    expect(untouched.overlayConfig).toBeNull();
    expect(untouched.status).toBe(projectStatusSchema.enum.complete);
    expect(reExportQ).toEqual([]);

    const paid = await render(cookie, id).send({ fieldValues: answers });

    expect(paid.status).toBe(202);
    const saved = await Project.findById(project._id).orFail();
    expect(saved.fieldValues.get("message")).toBe("Merry Xmas");
    expect(saved.pending?.fieldValues?.get("message")).toBe("New sign");
  });

  it("leaves a render's new answers unsaved when the render is refused", async () => {
    const { user, cookie } = await signedIn();
    const project = await makeProject(user._id);
    const id = project._id.toHexString();
    await render(cookie, id);

    const second = await render(cookie, id).send({
      fieldValues: { name: "Noam", message: "Changed" },
    });

    expect(second.status).toBe(409);
    expect(second.body.code).toBe(errorCodeSchema.enum.render_in_progress);
    const row = await Project.findById(project._id).orFail();
    expect(row.fieldValues.get("message")).toBe("Merry Xmas");
  });

  it("answers another user's project with 404 and changes nothing", async () => {
    const owner = await signedIn("owner@example.com");
    const other = await signedIn("other@example.com");
    const project = await makeProject(owner.user._id);
    await finishRender(owner.cookie, project);

    const res = await updateOverlay(other.cookie, project._id.toHexString(), {
      overlayConfig: look,
    });

    expect(res.status).toBe(404);
    expect(res.body.code).toBe(errorCodeSchema.enum.project_not_found);
    const row = await Project.findById(project._id).orFail();
    expect(row.overlayConfig).toBeNull();
    expect(reExportQ).toEqual([]);
  });
});
