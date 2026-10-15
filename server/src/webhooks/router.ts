import { errorCodeSchema } from "@creator/shared";
import express, { Router } from "express";
import { StatusCodes } from "http-status-codes";
import { Manager as RenderJobManager } from "../renderJobs/manager.js";
import { UnauthorizedError } from "../utils/customErrors.js";
import { getProvider } from "../video/index.js";

/**
 * Mounted BEFORE `express.json()` — the vendor signs the raw bytes, and a
 * parsed-and-reserialised body never matches. Fast on purpose: verify,
 * look the step up, enqueue, answer. Nothing is downloaded here; finalize
 * does that with the job's own retries. A bad signature is a 401; an
 * unknown or already-finished step is still a 200, because anything else
 * only earns a retry of a delivery we do not want.
 */
export const webhooksRouter = Router();

webhooksRouter.post(
  "/vendor",
  express.raw({ type: "*/*", limit: "1mb" }),
  async (req, res, next) => {
    try {
      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const headers = Object.fromEntries(
        Object.entries(req.headers).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])
      );
      const event = await getProvider().verifyWebhook(rawBody, headers);
      if (!event) throw new UnauthorizedError(errorCodeSchema.enum.bad_signature);
      const outcome = await RenderJobManager.onWebhook(event);
      res.status(StatusCodes.OK).json({ outcome });
    } catch (err) {
      next(err);
    }
  }
);
