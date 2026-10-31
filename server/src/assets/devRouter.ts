import { errorCodeSchema, uploadUrlBodySchema } from "@creator/shared";
import express, { Router } from "express";
import { StatusCodes } from "http-status-codes";
import { DiskStorage } from "../storage/disk.js";
import { getStorage } from "../storage/index.js";
import { ForbiddenError } from "../utils/customErrors.js";
import { validate } from "../utils/validate.js";
import { validation } from "./validation.js";

/**
 * Dev only, and mounted only when `ENABLE_DEV_UPLOAD=true`: in production
 * this route does not exist. It stands in for R2's side of a presigned PUT,
 * so it calls `DiskStorage` directly; there is no assets rule here for a
 * manager to hold. The token in the URL authorizes it, as a presigned
 * signature does, so no session cookie is needed.
 */
export const assetsDevRouter = Router();

assetsDevRouter.put(
  "/upload/:token",
  express.raw({ type: uploadUrlBodySchema.shape.contentType.options, limit: "15mb" }),
  validate(validation.receiveUpload, async (req, res) => {
    const storage = getStorage();
    const contentType = req.get("content-type") ?? "";
    const stored =
      storage instanceof DiskStorage &&
      (await storage.receiveUpload(req.params.token, req.body, contentType));
    if (!stored) throw new ForbiddenError(errorCodeSchema.enum.forbidden);
    res.status(StatusCodes.NO_CONTENT).end();
  })
);
