import { type ErrorCode, errorCodeSchema } from "@creator/shared";
import { StatusCodes } from "http-status-codes";
import { errorMessages } from "./errorMessages.js";

/**
 * Every error the API returns on purpose. Thrown by `code` alone, a value of
 * the shared `errorCodeSchema` the client switches on; the message comes
 * from `errorMessages`, so it is written once and can change without
 * breaking anything. `details` carries what is specific to this occurrence.
 * `errorHandler` turns these into `{ message, code, details? }`.
 */
export class CustomError extends Error {
  statusCode: number;
  code: ErrorCode;
  details: string[] | undefined;

  constructor(code: ErrorCode, statusCode: number, details?: string[]) {
    super(errorMessages[code]);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class BadRequestError extends CustomError {
  constructor(code: ErrorCode, details?: string[]) {
    super(code, StatusCodes.BAD_REQUEST, details);
  }
}

export class UnauthorizedError extends CustomError {
  constructor(code: ErrorCode, details?: string[]) {
    super(code, StatusCodes.UNAUTHORIZED, details);
  }
}

export class PaymentRequiredError extends CustomError {
  constructor(code: ErrorCode, details?: string[]) {
    super(code, StatusCodes.PAYMENT_REQUIRED, details);
  }
}

export class ForbiddenError extends CustomError {
  constructor(code: ErrorCode, details?: string[]) {
    super(code, StatusCodes.FORBIDDEN, details);
  }
}

export class NotFoundError extends CustomError {
  constructor(code: ErrorCode, details?: string[]) {
    super(code, StatusCodes.NOT_FOUND, details);
  }
}

export class ConflictError extends CustomError {
  constructor(code: ErrorCode, details?: string[]) {
    super(code, StatusCodes.CONFLICT, details);
  }
}

export class TooManyRequestsError extends CustomError {
  constructor(code: ErrorCode, details?: string[]) {
    super(code, StatusCodes.TOO_MANY_REQUESTS, details);
  }
}

/** A Zod failure. One detail line per failed field, `"path: message"`, from `validate()`. */
export class ValidationError extends BadRequestError {
  constructor(details: string[]) {
    super(errorCodeSchema.enum.validation_failed, details);
  }
}
