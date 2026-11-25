import { Router } from "express";
import { StatusCodes } from "http-status-codes";
import { requireAuth, userIdOf } from "../utils/auth.js";
import { validate } from "../utils/validate.js";
import { Manager } from "./manager.js";
import { validation } from "./validation.js";

/**
 * Mounted at `/api/characters`. Create and regenerate answer 202, not 201:
 * the character is `pending` until its sheet lands, and the client polls
 * the list for `ready`.
 */
export const charactersRouter = Router();

charactersRouter.use(requireAuth);

charactersRouter.get(
  "/",
  validate(validation.listByUser, async (req, res) => {
    const characters = await Manager.listByUser(userIdOf(req), req.query);
    res.status(StatusCodes.OK).json(await Promise.all(characters.map(Manager.toResponse)));
  })
);

charactersRouter.post(
  "/",
  validate(validation.create, async (req, res) => {
    const { character } = await Manager.create(userIdOf(req), req.body);
    res.status(StatusCodes.ACCEPTED).json(await Manager.toResponse(character));
  })
);

charactersRouter.patch(
  "/:id",
  validate(validation.rename, async (req, res) => {
    const character = await Manager.rename(req.params.id, userIdOf(req), req.body.label);
    res.status(StatusCodes.OK).json(await Manager.toResponse(character));
  })
);

/** A new sheet generation, from the same photos or from `newPhotos`. Charged like any sheet. */
charactersRouter.post(
  "/:id/regenerate",
  validate(validation.regenerateSheet, async (req, res) => {
    const { character } = await Manager.regenerateSheet(
      req.params.id,
      userIdOf(req),
      req.body.newPhotos
    );
    res.status(StatusCodes.ACCEPTED).json(await Manager.toResponse(character));
  })
);

charactersRouter.delete(
  "/:id",
  validate(validation.deleteCharacter, async (req, res) => {
    await Manager.deleteCharacter(req.params.id, userIdOf(req));
    res.status(StatusCodes.NO_CONTENT).end();
  })
);
