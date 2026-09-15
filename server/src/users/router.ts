import { Router } from "express";
import { StatusCodes } from "http-status-codes";
import {
  requireAuth,
  SESSION_COOKIE,
  sessionCookieOptions,
  signSession,
  userIdOf,
} from "../utils/auth.js";
import { validate } from "../utils/validate.js";
import { Manager } from "./manager.js";
import { validation } from "./validation.js";

/** Mounted at `/api/auth`. Register logs in as well — nobody wants two forms. */
export const authRouter = Router();

authRouter.post(
  "/register",
  validate(validation.register, async (req, res) => {
    const user = await Manager.register(req.body.email, req.body.password);
    res.cookie(SESSION_COOKIE, await signSession(user._id), sessionCookieOptions());
    res.status(StatusCodes.CREATED).json(Manager.toResponse(user));
  })
);

authRouter.post(
  "/login",
  validate(validation.login, async (req, res) => {
    const user = await Manager.login(req.body.email, req.body.password);
    res.cookie(SESSION_COOKIE, await signSession(user._id), sessionCookieOptions());
    res.status(StatusCodes.OK).json(Manager.toResponse(user));
  })
);

authRouter.post(
  "/logout",
  validate(validation.logout, async (_req, res) => {
    res.clearCookie(SESSION_COOKIE, { path: "/" });
    res.status(StatusCodes.NO_CONTENT).end();
  })
);

authRouter.get(
  "/me",
  requireAuth,
  validate(validation.me, async (req, res) => {
    const user = await Manager.getById(userIdOf(req));
    res.status(StatusCodes.OK).json(Manager.toResponse(user));
  })
);
