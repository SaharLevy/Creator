import { fileURLToPath } from "node:url";
import { Router } from "express";
import { StatusCodes } from "http-status-codes";
import { Manager as RenderJobManager } from "../renderJobs/manager.js";
import { requireAuth, userIdOf } from "../utils/auth.js";
import { validate } from "../utils/validate.js";
import { Manager } from "./manager.js";
import { validation } from "./validation.js";

export const projectsRouter = Router();

projectsRouter.use(requireAuth);

projectsRouter.get(
  "/",
  validate(validation.list, async (req, res) => {
    const projects = await Manager.listForUser(userIdOf(req));
    res.status(StatusCodes.OK).json(projects.map(Manager.toResponse));
  })
);

projectsRouter.post(
  "/",
  validate(validation.create, async (req, res) => {
    const project = await Manager.create(userIdOf(req), req.body);
    res.status(StatusCodes.CREATED).json(Manager.toResponse(project));
  })
);

projectsRouter.get(
  "/:id",
  validate(validation.get, async (req, res) => {
    const project = await Manager.getOwned(req.params.id, userIdOf(req));
    res.status(StatusCodes.OK).json(Manager.toResponse(project));
  })
);

projectsRouter.patch(
  "/:id",
  validate(validation.updateFieldValues, async (req, res) => {
    const project = await Manager.getOwned(req.params.id, userIdOf(req));
    const updated = await Manager.updateFieldValues(project, req.body.fieldValues);
    res.status(StatusCodes.OK).json(Manager.toResponse(updated));
  })
);

/** The paid button. Answers with the job's status projection, not the project. */
projectsRouter.post(
  "/:id/render",
  validate(validation.render, async (req, res) => {
    const project = await Manager.getOwned(req.params.id, userIdOf(req));
    const job = await Manager.requestRender(project);
    res.status(StatusCodes.ACCEPTED).json(RenderJobManager.toStatusResponse(job));
  })
);

projectsRouter.patch(
  "/:id/overlay",
  validate(validation.updateOverlay, async (req, res) => {
    const project = await Manager.getOwned(req.params.id, userIdOf(req));
    const updated = await Manager.updateOverlay(project, req.body);
    res.status(StatusCodes.OK).json(Manager.toResponse(updated));
  })
);

projectsRouter.get(
  "/:id/status",
  validate(validation.status, async (req, res) => {
    const project = await Manager.getOwned(req.params.id, userIdOf(req));
    res.status(StatusCodes.OK).json(await Manager.latestStatus(project));
  })
);

/** A redirect to a short-lived signed URL; on disk storage the file is served directly. */
projectsRouter.get(
  "/:id/download",
  validate(validation.download, async (req, res) => {
    const project = await Manager.getOwned(req.params.id, userIdOf(req));
    const url = await Manager.downloadUrl(project);
    if (url.startsWith("file://")) {
      res.status(StatusCodes.OK).sendFile(fileURLToPath(url));
      return;
    }
    res.redirect(StatusCodes.MOVED_TEMPORARILY, url);
  })
);

projectsRouter.delete(
  "/:id",
  validate(validation.remove, async (req, res) => {
    const project = await Manager.getOwned(req.params.id, userIdOf(req));
    await Manager.remove(project);
    res.status(StatusCodes.NO_CONTENT).end();
  })
);

/** Public. Mounted at `/api/share`, no auth — this is what the share page reads. */
export const shareRouter = Router();

shareRouter.get(
  "/:slug",
  validate(validation.share, async (req, res) => {
    res.status(StatusCodes.OK).json(await Manager.getPublic(req.params.slug));
  })
);
