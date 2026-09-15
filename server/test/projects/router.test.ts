import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Types } from "mongoose";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { Repo as CharacterRepo } from "../../src/characters/repo.js";
import { type RendersJob, setQueuesForTest } from "../../src/config/queues.js";
import { Project } from "../../src/projects/model.js";
import { Repo as ProjectRepo } from "../../src/projects/repo.js";
import { Repo as JobRepo } from "../../src/renderJobs/repo.js";
import { Repo as StepRepo } from "../../src/renderSteps/repo.js";
import { DiskStorage } from "../../src/storage/disk.js";
import { setStorage } from "../../src/storage/index.js";
import { Repo as TemplateRepo } from "../../src/templates/repo.js";
import { FakeProvider } from "../../src/video/fake.js";
import { setProvider } from "../../src/video/index.js";
import { useMongo } from "../setup/mongo.js";

process.env.SESSION_SECRET = "test-secret";
process.env.VIDEO_PROVIDER = "fake";

useMongo();

const app = createApp();
const PASSWORD = "correct horse battery";
const rendersQ: RendersJob[] = [];
const OVERLAY = {
  line1: "Noam",
  line2: "",
  font: "playfair",
  color: "#F5E6C8",
  position: "lower-third",
  fadeInAt: 1,
};

let dir: string;
let storage: DiskStorage;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "creator-projects-"));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
  setStorage(null);
  setProvider(null);
  setQueuesForTest(null, null);
});

beforeEach(() => {
  rmSync(join(dir, "storage"), { recursive: true, force: true });
  storage = new DiskStorage(join(dir, "storage"));
  setStorage(storage);
  setProvider(new FakeProvider());
  rendersQ.length = 0;
  setQueuesForTest({ add: async (_n, d) => rendersQ.push(d) }, { add: async () => undefined });
});

async function signUp(email: string): Promise<{ cookie: string; userId: string }> {
  const res = await request(app).post("/api/auth/register").send({ email, password: PASSWORD });
  if (res.status !== 201) throw new Error(`register failed: ${JSON.stringify(res.body)}`);
  const cookie = res.get("Set-Cookie")?.find((c) => c.startsWith("session="));
  if (cookie === undefined) throw new Error("no session cookie");
  return { cookie, userId: res.body._id as string };
}

function makeTemplate(status: "draft" | "live" | "retired" = "live") {
  return TemplateRepo.create({
    slug: "santa",
    title: "Santa",
    version: 3,
    occasions: ["christmas"],
    sourceVideoKey: "templates/santa/source.mp4",
    previewKey: "templates/santa/preview.mp4",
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
      {
        key: "gift",
        label: "Gift",
        kind: "diegetic",
        inputType: "text",
        maxLength: 20,
        required: false,
      },
    ],
    pipeline: [
      {
        type: "edit",
        promptTemplate:
          "{{face:0}} is the face; {{front:0}}, {{side:0}}, {{back:0}} the body. Edit Video 1.",
      },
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

function makeReadyCharacter(userId: string) {
  const id = new Types.ObjectId();
  return CharacterRepo.create({
    userId: new Types.ObjectId(userId),
    label: "Me",
    assetIds: [new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId()],
    photoCount: 3,
    sheetKeys: ["face", "front", "side", "back"].map((p) => `characters/${id}/g1/${p}.png`),
    status: "ready",
    generation: 1,
    consent: { acceptedAt: new Date(), wording: "This is me." },
  });
}

/** A signed-in user with a live template and a ready character, and one project if asked. */
async function scene(fieldValues: Record<string, string> = { name: "Noam" }) {
  const { cookie, userId } = await signUp("noam@example.com");
  const template = await makeTemplate();
  const character = await makeReadyCharacter(userId);
  const body = {
    templateId: template._id.toString(),
    characterIds: [character._id.toString()],
    fieldValues,
  };
  const created = await request(app).post("/api/projects").set("Cookie", cookie).send(body);
  if (created.status !== 201) throw new Error(`create failed: ${JSON.stringify(created.body)}`);
  const projectId = created.body._id as string;
  return { cookie, userId, template, character, projectId, body };
}

describe("POST /api/projects", () => {
  it("answers 404 template_not_found for a template that is not live", async () => {
    const { cookie, userId } = await signUp("noam@example.com");
    const template = await makeTemplate("draft");
    const character = await makeReadyCharacter(userId);
    const res = await request(app)
      .post("/api/projects")
      .set("Cookie", cookie)
      .send({
        templateId: template._id.toString(),
        characterIds: [character._id.toString()],
        fieldValues: { name: "Noam" },
      });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("template_not_found");
  });

  it("answers 201 with a snapshot of the template's recipe and a readable share slug", async () => {
    const { cookie, userId } = await signUp("noam@example.com");
    const template = await makeTemplate();
    const character = await makeReadyCharacter(userId);
    const res = await request(app)
      .post("/api/projects")
      .set("Cookie", cookie)
      .send({
        templateId: template._id.toString(),
        characterIds: [character._id.toString()],
        fieldValues: { name: "Noam Levy", gift: "bike" },
      });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      userId,
      templateId: template._id.toString(),
      templateVersion: 3,
      characterIds: [character._id.toString()],
      fieldValues: { name: "Noam Levy", gift: "bike" },
      overlayConfig: null,
      posterKey: null,
      status: "draft",
      failureCode: null,
    });
    expect(res.body.shareSlug).toMatch(/^noam-levy-[0-9a-f]{6}$/);
    expect(res.body).not.toHaveProperty("pipelineSnapshot");

    const stored = await ProjectRepo.findById(res.body._id as string);
    expect(stored?.pipelineSnapshot.sourceVideoKey).toBe("templates/santa/source.mp4");
    expect(stored?.pipelineSnapshot.durationSeconds).toBe(3);
    expect(stored?.pipelineSnapshot.seed).toBe(42);
    expect(stored?.pipelineSnapshot.steps.map((s) => s.type)).toEqual(["edit", "ffmpeg"]);
    expect(stored?.pipelineSnapshot.steps[0]?.promptTemplate).toContain("Edit Video 1");
  });

  it("answers 400 field_required when a required field is missing", async () => {
    const { cookie, userId } = await signUp("noam@example.com");
    const template = await makeTemplate();
    const character = await makeReadyCharacter(userId);
    const res = await request(app)
      .post("/api/projects")
      .set("Cookie", cookie)
      .send({
        templateId: template._id.toString(),
        characterIds: [character._id.toString()],
        fieldValues: { gift: "bike" },
      });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("field_required");
    expect(await Project.countDocuments({})).toBe(0);
  });

  it("answers 400 field_too_long when a value exceeds the field's maxLength", async () => {
    const { cookie, userId } = await signUp("noam@example.com");
    const template = await makeTemplate();
    const character = await makeReadyCharacter(userId);
    const res = await request(app)
      .post("/api/projects")
      .set("Cookie", cookie)
      .send({
        templateId: template._id.toString(),
        characterIds: [character._id.toString()],
        fieldValues: { name: "Noam", gift: "a".repeat(21) },
      });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("field_too_long");
  });

  it("answers 400 validation_failed with a details line for an empty characterIds", async () => {
    const { cookie } = await signUp("noam@example.com");
    const template = await makeTemplate();
    const res = await request(app)
      .post("/api/projects")
      .set("Cookie", cookie)
      .send({ templateId: template._id.toString(), characterIds: [], fieldValues: {} });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("validation_failed");
    expect(res.body.details).toEqual([expect.stringMatching(/^characterIds: /)]);
  });

  it("answers 404 character_not_found for another user's character", async () => {
    const { cookie } = await signUp("noam@example.com");
    const other = await signUp("other@example.com");
    const template = await makeTemplate();
    const character = await makeReadyCharacter(other.userId);
    const res = await request(app)
      .post("/api/projects")
      .set("Cookie", cookie)
      .send({
        templateId: template._id.toString(),
        characterIds: [character._id.toString()],
        fieldValues: { name: "Noam" },
      });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("character_not_found");
  });

  it("answers 401 unauthorized without a cookie", async () => {
    const res = await request(app).post("/api/projects").send({});
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("unauthorized");
  });
});

describe("GET /api/projects and GET /api/projects/:id", () => {
  it("lists the user's own projects and fetches one by id", async () => {
    const { cookie, projectId } = await scene();
    const other = await signUp("other@example.com");
    const list = await request(app).get("/api/projects").set("Cookie", cookie);
    expect(list.status).toBe(200);
    expect(list.body.map((p: { _id: string }) => p._id)).toEqual([projectId]);
    const one = await request(app).get(`/api/projects/${projectId}`).set("Cookie", cookie);
    expect(one.status).toBe(200);
    expect(one.body._id).toBe(projectId);
    const otherList = await request(app).get("/api/projects").set("Cookie", other.cookie);
    expect(otherList.body).toEqual([]);
  });

  it("answers 404 project_not_found for another user's project", async () => {
    const { projectId } = await scene();
    const other = await signUp("other@example.com");
    const res = await request(app).get(`/api/projects/${projectId}`).set("Cookie", other.cookie);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("project_not_found");
  });
});

describe("PATCH /api/projects/:id", () => {
  it("replaces the field values on a draft", async () => {
    const { cookie, projectId } = await scene({ name: "Noam", gift: "bike" });
    const res = await request(app)
      .patch(`/api/projects/${projectId}`)
      .set("Cookie", cookie)
      .send({ fieldValues: { name: "Dana", gift: "car" } });
    expect(res.status).toBe(200);
    expect(res.body.fieldValues).toEqual({ name: "Dana", gift: "car" });
    const stored = await ProjectRepo.findById(projectId);
    expect(Object.fromEntries(stored?.fieldValues ?? [])).toEqual({ name: "Dana", gift: "car" });
  });

  it("answers 400 field_required when the patch drops a required field", async () => {
    const { cookie, projectId } = await scene();
    const res = await request(app)
      .patch(`/api/projects/${projectId}`)
      .set("Cookie", cookie)
      .send({ fieldValues: { gift: "car" } });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("field_required");
  });

  it("answers 409 render_in_progress while a render is running", async () => {
    const { cookie, projectId } = await scene();
    await request(app).post(`/api/projects/${projectId}/render`).set("Cookie", cookie);
    const res = await request(app)
      .patch(`/api/projects/${projectId}`)
      .set("Cookie", cookie)
      .send({ fieldValues: { name: "Dana" } });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("render_in_progress");
  });

  it("answers 409 project_not_draft once a master exists", async () => {
    const { cookie, projectId } = await scene();
    await Project.findByIdAndUpdate(projectId, { status: "complete", masterKey: "m/master.mp4" });
    const res = await request(app)
      .patch(`/api/projects/${projectId}`)
      .set("Cookie", cookie)
      .send({ fieldValues: { name: "Dana" } });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("project_not_draft");
  });

  it("still accepts changes after a failed render that produced no master", async () => {
    const { cookie, projectId } = await scene();
    await Project.findByIdAndUpdate(projectId, { status: "failed", failureCode: "vendor_failed" });
    const res = await request(app)
      .patch(`/api/projects/${projectId}`)
      .set("Cookie", cookie)
      .send({ fieldValues: { name: "Dana", gift: "bike" } });
    expect(res.status).toBe(200);
    expect(res.body.fieldValues.gift).toBe("bike");
  });
});

describe("POST /api/projects/:id/render", () => {
  it("answers 202 with a queued job and puts one job on the renders queue", async () => {
    const { cookie, projectId, character } = await scene();
    const res = await request(app).post(`/api/projects/${projectId}/render`).set("Cookie", cookie);
    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({
      kind: "render",
      status: "queued",
      failureCode: null,
      startedAt: null,
      finishedAt: null,
    });
    expect(res.body.jobId).toMatch(/^[0-9a-f]{24}$/);
    expect(res.body).not.toHaveProperty("failureDetail");
    expect(rendersQ).toEqual([{ jobId: res.body.jobId }]);

    expect((await ProjectRepo.findById(projectId))?.status).toBe("rendering");
    const job = await JobRepo.findById(res.body.jobId as string);
    expect(job?.projectId?.toString()).toBe(projectId);
    expect(job?.inputs.sourceVideoKey).toBe("templates/santa/source.mp4");
    expect(job?.inputs.characters[0]?.sheetKeys).toEqual(character.sheetKeys);
    const steps = await StepRepo.listByJob(res.body.jobId as string);
    expect(steps.map((s) => s.type)).toEqual(["edit", "ffmpeg"]);
  });

  it("answers 409 render_in_progress while a render is already rendering", async () => {
    const { cookie, projectId } = await scene();
    await request(app).post(`/api/projects/${projectId}/render`).set("Cookie", cookie);
    const res = await request(app).post(`/api/projects/${projectId}/render`).set("Cookie", cookie);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("render_in_progress");
    expect(rendersQ).toHaveLength(1);
  });

  it("answers 409 character_not_ready when the character's sheet is pending", async () => {
    const { cookie, projectId, character } = await scene();
    await CharacterRepo.setStatus(character._id, "pending");
    const res = await request(app).post(`/api/projects/${projectId}/render`).set("Cookie", cookie);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("character_not_ready");
    expect(rendersQ).toHaveLength(0);
  });
});

describe("PATCH /api/projects/:id/overlay", () => {
  it("saves the overlay on a draft without queueing anything", async () => {
    const { cookie, projectId } = await scene();
    const res = await request(app)
      .patch(`/api/projects/${projectId}/overlay`)
      .set("Cookie", cookie)
      .send({ overlayConfig: OVERLAY, fieldValues: { name: "Noam Levy" } });
    expect(res.status).toBe(200);
    expect(res.body.overlayConfig).toEqual(OVERLAY);
    expect(res.body.fieldValues).toEqual({ name: "Noam Levy" });
    expect(rendersQ).toHaveLength(0);
    expect(await JobRepo.findLatestByProject(projectId)).toBeNull();
  });

  it("answers 409 diegetic_change when a diegetic field changes", async () => {
    const { cookie, projectId } = await scene({ name: "Noam", gift: "bike" });
    const res = await request(app)
      .patch(`/api/projects/${projectId}/overlay`)
      .set("Cookie", cookie)
      .send({ overlayConfig: OVERLAY, fieldValues: { name: "Noam", gift: "car" } });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("diegetic_change");
    const stored = await ProjectRepo.findById(projectId);
    expect(stored?.fieldValues.get("gift")).toBe("bike");
    expect(stored?.overlayConfig).toBeNull();
  });

  it("queues a one-step ffmpeg re-export over the stored master", async () => {
    const { cookie, projectId } = await scene();
    const masterKey = `projects/${projectId}/abc/master.mp4`;
    await Project.updateOne({ _id: projectId }, { masterKey, status: "complete" }).exec();
    const res = await request(app)
      .patch(`/api/projects/${projectId}/overlay`)
      .set("Cookie", cookie)
      .send({ overlayConfig: { ...OVERLAY, line1: "Dana" } });
    expect(res.status).toBe(200);
    expect(res.body.overlayConfig.line1).toBe("Dana");
    expect(rendersQ).toHaveLength(1);
    const job = await JobRepo.findById(rendersQ[0]?.jobId as string);
    expect(job?.kind).toBe("render");
    expect(job?.projectId?.toString()).toBe(projectId);
    expect(job?.inputs.sourceVideoKey).toBe(masterKey);
    expect(job?.inputs.characters).toEqual([]);
    const steps = await StepRepo.listByJob(job?._id as Types.ObjectId);
    expect(steps.map((s) => s.type)).toEqual(["ffmpeg"]);
    expect((await ProjectRepo.findById(projectId))?.status).toBe("rendering");
  });

  it("answers 409 render_in_progress while a render is rendering", async () => {
    const { cookie, projectId } = await scene();
    await request(app).post(`/api/projects/${projectId}/render`).set("Cookie", cookie);
    const res = await request(app)
      .patch(`/api/projects/${projectId}/overlay`)
      .set("Cookie", cookie)
      .send({ overlayConfig: OVERLAY });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("render_in_progress");
  });

  it("answers 400 validation_failed with a details line for a bad colour", async () => {
    const { cookie, projectId } = await scene();
    const res = await request(app)
      .patch(`/api/projects/${projectId}/overlay`)
      .set("Cookie", cookie)
      .send({ overlayConfig: { ...OVERLAY, color: "gold" } });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("validation_failed");
    expect(res.body.details).toEqual([expect.stringMatching(/^overlayConfig\.color: /)]);
  });
});

describe("GET /api/projects/:id/status", () => {
  it("answers 404 no_render_yet before the first render", async () => {
    const { cookie, projectId } = await scene();
    const res = await request(app).get(`/api/projects/${projectId}/status`).set("Cookie", cookie);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("no_render_yet");
  });

  it("answers the latest job's projection without failureDetail after a render", async () => {
    const { cookie, projectId } = await scene();
    const render = await request(app)
      .post(`/api/projects/${projectId}/render`)
      .set("Cookie", cookie);
    await JobRepo.markFailed(
      render.body.jobId as string,
      "failed",
      "vendor_failed",
      "raw vendor stack"
    );
    const res = await request(app).get(`/api/projects/${projectId}/status`).set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      jobId: render.body.jobId,
      kind: "render",
      status: "failed",
      failureCode: "vendor_failed",
    });
    expect(res.body.finishedAt).toEqual(expect.any(String));
    expect(res.body).not.toHaveProperty("failureDetail");
    expect(JSON.stringify(res.body)).not.toContain("raw vendor stack");
  });
});

describe("GET /api/projects/:id/download", () => {
  it("answers 404 export_not_ready when there is no export yet", async () => {
    const { cookie, projectId } = await scene();
    const res = await request(app).get(`/api/projects/${projectId}/download`).set("Cookie", cookie);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("export_not_ready");
  });

  it("serves the export file itself on disk storage", async () => {
    const { cookie, projectId } = await scene();
    const exportKey = `projects/${projectId}/export.mp4`;
    await storage.putBytes(exportKey, Buffer.from("not really mp4"), "video/mp4");
    await Project.updateOne({ _id: projectId }, { exportKey, status: "complete" }).exec();
    const res = await request(app)
      .get(`/api/projects/${projectId}/download`)
      .set("Cookie", cookie)
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on("data", (c: Buffer) => chunks.push(c));
        r.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.body.toString()).toBe("not really mp4");
  });
});

describe("DELETE /api/projects/:id", () => {
  it("answers 204 and the project is gone", async () => {
    const { cookie, projectId } = await scene();
    const res = await request(app).delete(`/api/projects/${projectId}`).set("Cookie", cookie);
    expect(res.status).toBe(204);
    expect(await ProjectRepo.findById(projectId)).toBeNull();
    const again = await request(app).get(`/api/projects/${projectId}`).set("Cookie", cookie);
    expect(again.status).toBe(404);
    expect(again.body.code).toBe("project_not_found");
  });

  it("answers 409 render_in_progress while rendering", async () => {
    const { cookie, projectId } = await scene();
    await request(app).post(`/api/projects/${projectId}/render`).set("Cookie", cookie);
    const res = await request(app).delete(`/api/projects/${projectId}`).set("Cookie", cookie);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("render_in_progress");
    expect(await ProjectRepo.findById(projectId)).not.toBeNull();
  });

  it("answers 404 project_not_found for another user's project and leaves it alone", async () => {
    const { projectId } = await scene();
    const other = await signUp("other@example.com");
    const res = await request(app).delete(`/api/projects/${projectId}`).set("Cookie", other.cookie);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("project_not_found");
    expect(await ProjectRepo.findById(projectId)).not.toBeNull();
  });
});

describe("GET /api/share/:slug", () => {
  it("answers 404 project_not_found for a project that is not complete", async () => {
    const { projectId } = await scene();
    const project = await ProjectRepo.findById(projectId);
    const res = await request(app).get(`/api/share/${project?.shareSlug}`);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("project_not_found");
  });

  it("answers 404 project_not_found for an unknown slug", async () => {
    const res = await request(app).get("/api/share/nobody-000000");
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("project_not_found");
  });

  it("answers the public page data for a complete project, without auth", async () => {
    const { projectId } = await scene();
    const exportKey = `projects/${projectId}/export.mp4`;
    const posterKey = `projects/${projectId}/poster.jpg`;
    await Project.updateOne(
      { _id: projectId },
      { exportKey, posterKey, status: "complete", overlayConfig: { ...OVERLAY, line2: "2026" } }
    ).exec();
    const project = await ProjectRepo.findById(projectId);
    const res = await request(app).get(`/api/share/${project?.shareSlug}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      shareSlug: project?.shareSlug,
      templateTitle: "Santa",
      line1: "Noam",
      line2: "2026",
    });
    expect(res.body.posterUrl).toBe(await storage.signedGetUrl(posterKey, 0));
    expect(res.body.videoUrl).toBe(await storage.signedGetUrl(exportKey, 0));
    expect(Date.parse(res.body.createdAt as string)).not.toBeNaN();
    expect(res.body).not.toHaveProperty("userId");
    expect(res.body).not.toHaveProperty("fieldValues");
  });

  it("keeps serving a sent link while a re-render runs or after one fails", async () => {
    const { projectId } = await scene();
    await Project.updateOne(
      { _id: projectId },
      {
        exportKey: `projects/${projectId}/export.mp4`,
        posterKey: `projects/${projectId}/poster.jpg`,
        overlayConfig: OVERLAY,
      }
    ).exec();
    const project = await ProjectRepo.findById(projectId);
    for (const status of ["rendering", "failed"] as const) {
      await Project.updateOne({ _id: projectId }, { status }).exec();
      const res = await request(app).get(`/api/share/${project?.shareSlug}`);
      expect(res.status).toBe(200);
    }
  });
});
