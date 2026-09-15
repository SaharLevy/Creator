import express, { Router } from "express";
import { StatusCodes } from "http-status-codes";
import { requireAuth, userIdOf } from "../utils/auth.js";
import { validate } from "../utils/validate.js";
import { Manager } from "./manager.js";
import { validation } from "./validation.js";

export const assetsRouter = Router();

assetsRouter.use(requireAuth);

assetsRouter.post(
  "/upload-url",
  validate(validation.uploadUrl, async (req, res) => {
    res.status(StatusCodes.CREATED).json(await Manager.requestUpload(userIdOf(req), req.body));
  })
);

/** Dev-only target of the upload URL when storage is local disk. Raw image bytes in. */
assetsRouter.put(
  "/:id/upload",
  express.raw({ type: "image/*", limit: "15mb" }),
  validate(validation.receiveUpload, async (req, res) => {
    const asset = await Manager.getOwned(req.params.id, userIdOf(req));
    await Manager.receiveUpload(asset, req.body, req.get("content-type") ?? "");
    res.status(StatusCodes.NO_CONTENT).end();
  })
);

assetsRouter.post(
  "/:id/confirm",
  validate(validation.confirm, async (req, res) => {
    const asset = await Manager.getOwned(req.params.id, userIdOf(req));
    res.status(StatusCodes.OK).json(Manager.toResponse(await Manager.confirm(asset)));
  })
);

assetsRouter.delete(
  "/:id",
  validate(validation.remove, async (req, res) => {
    const asset = await Manager.getOwned(req.params.id, userIdOf(req));
    await Manager.remove(asset);
    res.status(StatusCodes.NO_CONTENT).end();
  })
);
