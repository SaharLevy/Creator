import { StatusCodes } from "http-status-codes";

/**
 * Every error the API returns on purpose. `code` is a stable machine string
 * (`insufficient_credits`, not "Not enough credits") so the client switches
 * on it and the message can change without breaking anything. Routers throw
 * these; `errorHandler` turns them into `{ message, code, details? }`.
 */
export class CustomError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class BadRequestError extends CustomError {
  constructor(message: string, code = "bad_request") {
    super(message, StatusCodes.BAD_REQUEST, code);
  }
}

export class UnauthorizedError extends CustomError {
  constructor(message = "Not signed in", code = "unauthorized") {
    super(message, StatusCodes.UNAUTHORIZED, code);
  }
}

export class PaymentRequiredError extends CustomError {
  constructor(message: string, code = "insufficient_credits") {
    super(message, StatusCodes.PAYMENT_REQUIRED, code);
  }
}

export class ForbiddenError extends CustomError {
  constructor(message = "Not allowed", code = "forbidden") {
    super(message, StatusCodes.FORBIDDEN, code);
  }
}

export class NotFoundError extends CustomError {
  constructor(message: string, code = "not_found") {
    super(message, StatusCodes.NOT_FOUND, code);
  }
}

export class ConflictError extends CustomError {
  constructor(message: string, code = "conflict") {
    super(message, StatusCodes.CONFLICT, code);
  }
}

export class TooManyRequestsError extends CustomError {
  constructor(message = "Too many requests", code = "rate_limited") {
    super(message, StatusCodes.TOO_MANY_REQUESTS, code);
  }
}

/** One line per failed field, `"path: message"`, produced by `validate()`. */
export class ValidationError extends CustomError {
  details: string[];

  constructor(message: string, details: string[]) {
    super(message, StatusCodes.BAD_REQUEST, "validation_failed");
    this.details = details;
  }
}
