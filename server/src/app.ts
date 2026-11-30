import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import { assetsDevRouter } from "./assets/devRouter.js";
import { assetsRouter } from "./assets/router.js";
import { billingRouter } from "./billing/router.js";
import { charactersRouter } from "./characters/router.js";
import { creditLedgerDevRouter } from "./creditLedger/devRouter.js";
import { projectsDevRouter } from "./projects/devRouter.js";
import { projectsRouter, shareRouter } from "./projects/router.js";
import { templatesRouter } from "./templates/router.js";
import { usersRouter } from "./users/router.js";
import { errorHandler } from "./utils/errorHandler.js";
import { webhooksRouter } from "./webhooks/router.js";

/**
 * The Express app, without a listener so tests can mount it in supertest.
 * Order matters once: webhook routes take the raw body and must be mounted
 * before `express.json()`. `credentials: true` on cors is what lets the
 * session cookie travel from the client's origin, which is why the origin
 * must be pinned in production: reflecting any origin with credentials on
 * would leave `sameSite` as the only thing between a stranger's page and a
 * user's session.
 *
 * `assetsDevRouter` and `projectsDevRouter` stand in for R2 when storage is
 * local disk. Each is mounted only on an explicit `ENABLE_DEV_*=true`, not
 * on `NODE_ENV`, so a misread environment can't expose it; and before its
 * slice's router, whose `requireAuth` would otherwise answer the cookieless
 * request with a 401. `creditLedgerDevRouter` grants free credits under
 * `ENABLE_DEV_CREDITS`, on the same rule, so dev needs no Stripe keys.
 */
export function createApp(): express.Express {
  const app = express();
  app.use("/api/webhooks", webhooksRouter);
  app.use(cors({ origin: clientOrigin(), credentials: true }));
  app.use(express.json());
  app.use(cookieParser());
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });
  app.use("/api/auth", usersRouter);
  app.use("/api/templates", templatesRouter);
  if (process.env.ENABLE_DEV_UPLOAD === "true") app.use("/api/assets", assetsDevRouter);
  app.use("/api/assets", assetsRouter);
  app.use("/api/characters", charactersRouter);
  if (process.env.ENABLE_DEV_DOWNLOAD === "true") app.use("/api/projects", projectsDevRouter);
  app.use("/api/projects", projectsRouter);
  app.use("/api/share", shareRouter);
  app.use("/api/billing", billingRouter);
  if (process.env.ENABLE_DEV_CREDITS === "true") app.use("/api/credits", creditLedgerDevRouter);
  app.use(errorHandler);
  return app;
}

/**
 * Any origin is allowed only on a local machine (`development` or `test`).
 * Everywhere else, staging included, a missing `CLIENT_ORIGIN` stops the
 * server, so a deploy with an unexpected `NODE_ENV` fails closed.
 */
function clientOrigin(): string | true {
  const origin = process.env.CLIENT_ORIGIN;
  if (origin) return origin;
  if (["development", "test"].includes(process.env.NODE_ENV ?? "")) return true;
  throw new Error("CLIENT_ORIGIN is not set");
}
