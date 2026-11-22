import { Router } from "express";
import { StatusCodes } from "http-status-codes";
import { requireAuth, userIdOf } from "../utils/auth.js";
import { validate } from "../utils/validate.js";
import { Manager } from "./manager.js";
import { validation } from "./validation.js";

/** Enough for a few renders and sheets; call again for more. */
const DEV_GRANT_CREDITS = 100;

/**
 * Dev only, and mounted only when `ENABLE_DEV_CREDITS=true`: in production
 * this route does not exist. It stands in for Stripe checkout until that
 * lands, so the client can reach a paid render. The amount is fixed here,
 * not read from the body: the server owns credit amounts. The balance
 * comes back through `GET /api/auth/me`.
 */
export const creditLedgerDevRouter = Router();

creditLedgerDevRouter.post(
  "/dev-grant",
  requireAuth,
  validate(validation.grant, async (req, res) => {
    await Manager.grant(userIdOf(req), DEV_GRANT_CREDITS);
    res.status(StatusCodes.NO_CONTENT).end();
  })
);
