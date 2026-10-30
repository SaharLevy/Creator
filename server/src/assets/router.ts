import { errorCodeSchema, uploadUrlBodySchema } from "@creator/shared";
import express, { type NextFunction, type Request, type Response, Router } from "express";
import { StatusCodes } from "http-status-codes";
import { requireAuth, userIdOf } from "../utils/auth.js";
import { ForbiddenError } from "../utils/customErrors.js";
import { validate } from "../utils/validate.js";
import { Manager } from "./manager.js";
import { validation } from "./validation.js";

/**
 * Mounted at `/api/assets`. Every route is the signed-in user's own photos,
 * except the dev upload, which a token in its URL authorizes the way a
 * presigned URL is authorized, with no cookie.
 */
export const assetsRouter = Router();

/** Refuses before the body is read, so production never buffers photo bytes. */
function directUploadOnly(_req: Request, _res: Response, next: NextFunction): void {
  if (!Manager.acceptsDirectUpload()) throw new ForbiddenError(errorCodeSchema.enum.forbidden);
  next();
}

/** Dev only: where the upload URL points when storage is local disk. Raw image bytes in. */
assetsRouter.put(
  "/upload/:token",
  directUploadOnly,
  express.raw({ type: uploadUrlBodySchema.shape.contentType.options, limit: "15mb" }),
  validate(validation.receiveUpload, async (req, res) => {
    const contentType = req.get("content-type") ?? "";
    await Manager.receiveUpload(req.params.token, req.body, contentType);
    res.status(StatusCodes.NO_CONTENT).end();
  })
);

assetsRouter.use(requireAuth);

assetsRouter.post(
  "/upload-url",
  validate(validation.requestUpload, async (req, res) => {
    res.status(StatusCodes.CREATED).json(await Manager.requestUpload(userIdOf(req), req.body));
  })
);

assetsRouter.post(
  "/:id/confirm",
  validate(validation.confirm, async (req, res) => {
    const asset = await Manager.confirm(req.params.id, userIdOf(req));
    res.status(StatusCodes.OK).json(Manager.toResponse(asset));
  })
);

assetsRouter.delete(
  "/:id",
  validate(validation.deleteAsset, async (req, res) => {
    await Manager.deleteAsset(req.params.id, userIdOf(req));
    res.status(StatusCodes.NO_CONTENT).end();
  })
);
