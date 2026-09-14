import cors from "cors";
import express from "express";
import { errorHandler } from "./utils/errorHandler.js";
import { webhooksRouter } from "./webhooks/router.js";

/**
 * The Express app, without a listener so tests can mount it in supertest.
 * Order matters once: webhook routes take the raw body and must be mounted
 * before `express.json()`.
 */
export function createApp(): express.Express {
  const app = express();
  app.use("/api/webhooks", webhooksRouter);
  app.use(cors({ origin: process.env.CLIENT_ORIGIN ?? true }));
  app.use(express.json());
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });
  app.use(errorHandler);
  return app;
}
