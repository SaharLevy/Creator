import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import { assetsRouter } from "./assets/router.js";
import { charactersRouter } from "./characters/router.js";
import { projectsRouter, shareRouter } from "./projects/router.js";
import { templatesRouter } from "./templates/router.js";
import { authRouter } from "./users/router.js";
import { errorHandler } from "./utils/errorHandler.js";
import { webhooksRouter } from "./webhooks/router.js";

/**
 * The Express app, without a listener so tests can mount it in supertest.
 * Order matters once: webhook routes take the raw body and must be mounted
 * before `express.json()`. `credentials: true` on cors is what lets the
 * session cookie travel from the client's origin — which is why the origin
 * must be pinned in production: reflecting any origin with credentials on
 * would leave `sameSite` as the only thing between a stranger's page and a
 * user's session.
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
  app.use("/api/auth", authRouter);
  app.use("/api/templates", templatesRouter);
  app.use("/api/assets", assetsRouter);
  app.use("/api/characters", charactersRouter);
  app.use("/api/projects", projectsRouter);
  app.use("/api/share", shareRouter);
  app.use(errorHandler);
  return app;
}

function clientOrigin(): string | true {
  const origin = process.env.CLIENT_ORIGIN;
  if (origin) return origin;
  if (process.env.NODE_ENV === "production") throw new Error("CLIENT_ORIGIN is not set");
  return true;
}
