import { Router } from "express";
import { StatusCodes } from "http-status-codes";
import { Manager as RenderJobManager } from "../renderJobs/manager.js";
import { requireAuth, userIdOf } from "../utils/auth.js";
import { validate } from "../utils/validate.js";
import { Manager } from "./manager.js";
import { validation } from "./validation.js";

/**
 * Mounted at `/api/projects`. Render answers 202 with the job's status, not
 * the project: the video arrives later, and the client polls `/:id/status`.
 */
export const projectsRouter = Router();

projectsRouter.use(requireAuth);

projectsRouter.get(
  "/",
  validate(validation.listByUser, async (req, res) => {
    const projects = await Manager.listByUser(userIdOf(req), req.query);
    res.status(StatusCodes.OK).json(await Promise.all(projects.map(Manager.toResponse)));
  })
);

projectsRouter.post(
  "/",
  validate(validation.create, async (req, res) => {
    const project = await Manager.create(userIdOf(req), req.body);
    res.status(StatusCodes.CREATED).json(await Manager.toResponse(project));
  })
);

projectsRouter.get(
  "/:id",
  validate(validation.findById, async (req, res) => {
    const project = await Manager.findById(req.params.id, userIdOf(req));
    res.status(StatusCodes.OK).json(await Manager.toResponse(project));
  })
);

projectsRouter.patch(
  "/:id",
  validate(validation.updateFieldValues, async (req, res) => {
    const project = await Manager.updateFieldValues(
      req.params.id,
      userIdOf(req),
      req.body.fieldValues
    );
    res.status(StatusCodes.OK).json(await Manager.toResponse(project));
  })
);

/** The paid button. Credits are reserved here once the ledger exists. */
projectsRouter.post(
  "/:id/render",
  validate(validation.requestRender, async (req, res) => {
    const job = await Manager.requestRender(req.params.id, userIdOf(req), req.body.fieldValues);
    res.status(StatusCodes.ACCEPTED).json(RenderJobManager.toStatusResponse(job));
  })
);

/** The free path. A project with a video comes back `rendering` while the text is redrawn. */
projectsRouter.patch(
  "/:id/overlay",
  validate(validation.updateOverlay, async (req, res) => {
    const project = await Manager.updateOverlay(req.params.id, userIdOf(req), req.body);
    res.status(StatusCodes.OK).json(await Manager.toResponse(project));
  })
);

projectsRouter.get(
  "/:id/status",
  validate(validation.findLatestByProject, async (req, res) => {
    const job = await Manager.findLatestByProject(req.params.id, userIdOf(req));
    res.status(StatusCodes.OK).json(RenderJobManager.toStatusResponse(job));
  })
);

/** A redirect to a short-lived signed URL, so the video never streams through the API. */
projectsRouter.get(
  "/:id/download",
  validate(validation.downloadUrl, async (req, res) => {
    res.redirect(
      StatusCodes.MOVED_TEMPORARILY,
      await Manager.downloadUrl(req.params.id, userIdOf(req))
    );
  })
);

projectsRouter.delete(
  "/:id",
  validate(validation.deleteProject, async (req, res) => {
    await Manager.deleteProject(req.params.id, userIdOf(req));
    res.status(StatusCodes.NO_CONTENT).end();
  })
);

/** Public, no auth. Mounted at `/api/share`; the share page is built from this. */
export const shareRouter = Router();

shareRouter.get(
  "/:slug",
  validate(validation.findByShareSlug, async (req, res) => {
    res.status(StatusCodes.OK).json(await Manager.findByShareSlug(req.params.slug));
  })
);
