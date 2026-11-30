import { Router } from "express";
import { StatusCodes } from "http-status-codes";
import { requireAuth, userIdOf } from "../utils/auth.js";
import { validate } from "../utils/validate.js";
import { Manager } from "./manager.js";
import { validation } from "./validation.js";

/**
 * Packs are public, so the price shows before signup. Credits land through
 * the Stripe webhook in `webhooks/router.ts`, never through this router:
 * returning from checkout proves nothing.
 */
export const billingRouter = Router();

billingRouter.get(
  "/packs",
  validate(validation.listPacks, async (_req, res) => {
    res.status(StatusCodes.OK).json(Manager.listPacks());
  })
);

billingRouter.post(
  "/checkout-session",
  requireAuth,
  validate(validation.createCheckoutSession, async (req, res) => {
    res
      .status(StatusCodes.CREATED)
      .json(await Manager.createCheckoutSession(userIdOf(req), req.body.packId));
  })
);
