import { type ErrorResponse, errorCodeSchema } from "@creator/shared";
import type { NextFunction, Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import { CustomError } from "./customErrors.js";
import { errorMessages } from "./errorMessages.js";

/**
 * Last middleware in the chain. Anything that is not a `CustomError` is a bug
 * or an outage, so the client gets a generic 500 and the real error goes to
 * the log — never the message, which may carry a vendor URL or a stack.
 */
export const errorHandler = (
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void => {
  if (err instanceof CustomError) {
    const body: ErrorResponse = { message: err.message, code: err.code };
    if (err.details !== undefined) body.details = err.details;
    res.status(err.statusCode).json(body);
    return;
  }

  console.error(err);
  const body: ErrorResponse = {
    message: errorMessages.internal,
    code: errorCodeSchema.enum.internal,
  };
  res.status(StatusCodes.INTERNAL_SERVER_ERROR).json(body);
};
