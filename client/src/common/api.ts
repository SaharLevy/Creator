import { type ErrorCode, errorCodeSchema, errorResponseSchema } from "@creator/shared";
import axios, { type AxiosRequestConfig } from "axios";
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
 * A full URL on the server, for what the browser opens itself rather than
 * through `request`: a download, or a share link to copy. Joined as axios
 * joins `baseURL`, so a path in `VITE_API_URL` is kept.
 */
export function apiHref(path: string): string {
  return `${API_URL.replace(/\/+$/, "")}${path}`;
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
 * The one axios instance. `withCredentials` sends the session cookie. Axios
 * sets `Content-Type: application/json` only when there is a body, so a GET
 * does not force a CORS preflight.
 */
const http = axios.create({ baseURL: API_URL, withCredentials: true });

/**
 * Calls the API and parses the body with a schema from `@creator/shared`,
 * so a response that drifted from the contract fails here, not three
 * components later. The drift is logged and thrown as `internal`, keeping
 * Zod's issue dump off the screen.
 */
export async function request<T>(path: string, schema: z.ZodType<T>, config?: AxiosRequestConfig) {
  const body = await send(path, config);
  const parsed = schema.safeParse(body);
  if (parsed.success) return parsed.data;
  console.error(`Response from ${path} does not match its schema`, parsed.error.issues);
  throw new ApiError(200, errorCodeSchema.enum.internal, `Response from ${path} failed its schema`);
}

/** For endpoints that answer 204 with no body (logout). */
export async function requestNoContent(path: string, config?: AxiosRequestConfig): Promise<void> {
  await send(path, config);
}

/**
 * A file sent straight to storage at a presigned URL, so the bytes never
 * pass through the API. Plain axios, not `http`: no base URL, and no session
 * cookie for a storage host. The content type must be the one the URL was
 * signed for. Errors name only the origin: the URL's query is a live
 * upload credential.
 */
export async function putFile(url: string, file: File): Promise<void> {
  try {
    await axios.put(url, file, { headers: { "Content-Type": file.type } });
  } catch (error) {
    throw toApiError(new URL(url).origin, error);
  }
}

async function send(path: string, config?: AxiosRequestConfig): Promise<unknown> {
  try {
    const response = await http.request({ ...config, url: path });
    return response.data;
  } catch (error) {
    throw toApiError(path, error);
  }
}

/** No response at all (network down, CORS refused) is status `0`. */
function toApiError(path: string, error: unknown): ApiError {
  if (!axios.isAxiosError(error) || !error.response) {
    return new ApiError(0, errorCodeSchema.enum.internal, `Network request to ${path} failed`);
  }
  const { status, data } = error.response;
  const parsed = errorResponseSchema.safeParse(data);
  if (!parsed.success) {
    const message = `${path} answered ${status} without the error shape`;
    return new ApiError(status, errorCodeSchema.enum.internal, message);
  }
  return new ApiError(status, parsed.data.code, parsed.data.message, parsed.data.details);
}
