import { Router } from "express";
import { StatusCodes } from "http-status-codes";
import { validate } from "../utils/validate.js";
import { Manager } from "./manager.js";
import { validation } from "./validation.js";

/** Public: the gallery is the landing page, so no auth on reads. */
export const templatesRouter = Router();

templatesRouter.get(
  "/",
  validate(validation.listLive, async (req, res) => {
    res.status(StatusCodes.OK).json(await Manager.listLive(req.query));
  })
);

templatesRouter.get(
  "/:slug",
  validate(validation.findLiveBySlug, async (req, res) => {
    res.status(StatusCodes.OK).json(await Manager.findLiveBySlug(req.params.slug));
  })
);
