import en from "../locales/en.json";
import { ApiError } from "./api";

type ErrorKey = keyof typeof en.errors;

/**
 * The `errors.*` translation key for a failed request. The client switches
 * on the server's `code`, never shows its `message`, so the text can be
 * translated. A code without its own entry reads as `internal`; a request
 * that never reached the server reads as `network`.
 */
export function errorKey(error: Error): `errors.${ErrorKey}` {
  if (!(error instanceof ApiError)) return "errors.internal";
  if (error.status === 0) return "errors.network";
  return error.code in en.errors ? `errors.${error.code as ErrorKey}` : "errors.internal";
}
