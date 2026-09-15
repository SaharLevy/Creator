import { Router } from "express";
import { StatusCodes } from "http-status-codes";
import { validate } from "../utils/validate.js";
import { Manager } from "./manager.js";
import { validation } from "./validation.js";

/** Public: the gallery is the landing page, so no auth on reads. */
export const templatesRouter = Router();

templatesRouter.get(
  "/",
  validate(validation.list, async (_req, res) => {
    res.status(StatusCodes.OK).json(await Manager.listLive());
  })
);

templatesRouter.get(
  "/:slug",
  validate(validation.getBySlug, async (req, res) => {
    res.status(StatusCodes.OK).json(await Manager.getBySlug(req.params.slug));
  })
);
