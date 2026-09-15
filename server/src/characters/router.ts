import { Router } from "express";
import { StatusCodes } from "http-status-codes";
import { requireAuth, userIdOf } from "../utils/auth.js";
import { validate } from "../utils/validate.js";
import { Manager } from "./manager.js";
import { validation } from "./validation.js";

export const charactersRouter = Router();

charactersRouter.use(requireAuth);

charactersRouter.get(
  "/",
  validate(validation.list, async (req, res) => {
    const characters = await Manager.listForUser(userIdOf(req));
    res.status(StatusCodes.OK).json(characters.map(Manager.toResponse));
  })
);

/** 202, not 201: the character exists but its sheet is still being made. */
charactersRouter.post(
  "/",
  validate(validation.create, async (req, res) => {
    const { character } = await Manager.create(userIdOf(req), req.body);
    res.status(StatusCodes.ACCEPTED).json(Manager.toResponse(character));
  })
);

charactersRouter.patch(
  "/:id",
  validate(validation.rename, async (req, res) => {
    const character = await Manager.getOwned(req.params.id, userIdOf(req));
    res
      .status(StatusCodes.OK)
      .json(Manager.toResponse(await Manager.rename(character, req.body.label)));
  })
);

/** The included redo — a new sheet generation from the same photos. */
charactersRouter.post(
  "/:id/regenerate",
  validate(validation.regenerate, async (req, res) => {
    const character = await Manager.getOwned(req.params.id, userIdOf(req));
    await Manager.regenerateSheet(character);
    const pending = await Manager.getOwned(req.params.id, userIdOf(req));
    res.status(StatusCodes.ACCEPTED).json(Manager.toResponse(pending));
  })
);

charactersRouter.delete(
  "/:id",
  validate(validation.remove, async (req, res) => {
    const character = await Manager.getOwned(req.params.id, userIdOf(req));
    await Manager.remove(character);
    res.status(StatusCodes.NO_CONTENT).end();
  })
);
