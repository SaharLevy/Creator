import { errorCodeSchema } from "@creator/shared";
import { Router } from "express";
import { MemoryStore, rateLimit } from "express-rate-limit";
import { StatusCodes } from "http-status-codes";
import { endSession, requireAuth, startSession, userIdOf } from "../utils/auth.js";
import { TooManyRequestsError } from "../utils/customErrors.js";
import { validate } from "../utils/validate.js";
import { Manager } from "./manager.js";
import { validation } from "./validation.js";

/**
 * Register and login share one budget per IP: each attempt is a 128 MB
 * scrypt, so this guards the CPU as much as the passwords. In memory,
 * because MVP runs one server; a second instance needs a Redis store.
 * The store is exported so tests can reset it between cases.
 */
export const authLimitStore = new MemoryStore();
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  store: authLimitStore,
  handler: (_req, _res, next) => next(new TooManyRequestsError(errorCodeSchema.enum.rate_limited)),
});

/** Mounted at `/api/auth`. Register logs in as well: nobody wants two forms. */
export const usersRouter = Router();

usersRouter.post(
  "/register",
  authLimiter,
  validate(validation.register, async (req, res) => {
    const user = await Manager.register(req.body.email, req.body.password);
    await startSession(res, user._id);
    res.status(StatusCodes.CREATED).json(Manager.toResponse(user));
  })
);

usersRouter.post(
  "/login",
  authLimiter,
  validate(validation.login, async (req, res) => {
    const user = await Manager.login(req.body.email, req.body.password);
    await startSession(res, user._id);
    res.status(StatusCodes.OK).json(Manager.toResponse(user));
  })
);

usersRouter.post(
  "/logout",
  validate(validation.logout, async (_req, res) => {
    endSession(res);
    res.status(StatusCodes.NO_CONTENT).end();
  })
);

usersRouter.get(
  "/me",
  requireAuth,
  validate(validation.me, async (req, res) => {
    const user = await Manager.findById(userIdOf(req));
    res.status(StatusCodes.OK).json(Manager.toResponse(user));
  })
);
