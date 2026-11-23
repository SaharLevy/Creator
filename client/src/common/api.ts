import { type ErrorCode, errorCodeSchema, errorResponseSchema } from "@creator/shared";
import type { z } from "zod";

/**
 * The server's origin. A dev machine falls back to the compose port; a
 * production build without `VITE_API_URL` stops at load instead of quietly
 * calling localhost from a user's browser.
 */
const API_URL = apiUrl();

function apiUrl(): string {
  const url = import.meta.env.VITE_API_URL;
  if (url) return url;
  if (import.meta.env.DEV) return "http://localhost:4000";
  throw new Error("VITE_API_URL is not set");
}

/**
 * A failed request, carrying the server's `{ message, code, details }`.
 * Pages show it by `code` through `errorKey()`; `message` is for logs and
 * devtools only, never rendered. Anything that isn't the error shape (a
 * proxy's HTML page, a network failure with status `0`, a body that drifted
 * from its schema) becomes `internal`, so callers handle one error type.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details: string[] = []
  ) {
    super(message);
  }
}

/**
 * Calls the API and parses the body with a schema from `@creator/shared`,
 * so a response that drifted from the contract fails here, not three
 * components later. The drift is logged and thrown as `internal`, keeping
 * Zod's issue dump off the screen. `credentials: "include"` sends the
 * session cookie.
 */
export async function request<T>(path: string, schema: z.ZodType<T>, init?: RequestInit) {
  const body = await send(path, init);
  const parsed = schema.safeParse(body);
  if (parsed.success) return parsed.data;
  console.error(`Response from ${path} does not match its schema`, parsed.error.issues);
  throw new ApiError(200, errorCodeSchema.enum.internal, `Response from ${path} failed its schema`);
}

/** For endpoints that answer 204 with no body (logout). */
export async function requestNoContent(path: string, init?: RequestInit): Promise<void> {
  await send(path, init);
}

/** `Content-Type` only when there is a body: on a GET it would force a CORS preflight. */
async function send(path: string, init?: RequestInit): Promise<unknown> {
  const headers = new Headers(init?.headers);
  if (init?.body) headers.set("Content-Type", "application/json");
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    credentials: "include",
    headers,
  }).catch(() => {
    throw new ApiError(0, errorCodeSchema.enum.internal, `Network request to ${path} failed`);
  });
  const body: unknown = response.status === 204 ? null : await response.json().catch(() => null);
  if (response.ok) return body;
  const error = errorResponseSchema.safeParse(body);
  if (!error.success) {
    const message = `${path} answered ${response.status} without the error shape`;
    throw new ApiError(response.status, errorCodeSchema.enum.internal, message);
  }
  throw new ApiError(response.status, error.data.code, error.data.message, error.data.details);
}
