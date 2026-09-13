import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { ValidationError } from "./customErrors.js";

type InferOrEmpty<S> = S extends z.ZodTypeAny ? z.infer<S> : Record<string, never>;

type ValidatedRequest<SParams, SBody, SQuery> = Request<
  InferOrEmpty<SParams>,
  unknown,
  InferOrEmpty<SBody>,
  InferOrEmpty<SQuery>
>;

/**
 * Wraps a route handler so `req.params`, `req.body` and `req.query` arrive
 * parsed and typed from the schemas in the slice's `validation.ts`. A Zod
 * failure becomes a `ValidationError`; anything else the handler throws is
 * passed to `errorHandler` — so handlers never write try/catch.
 *
 * `req.query` is a getter in Express 5, so it is replaced with
 * `defineProperty` rather than assigned.
 */
export const validate = <
  SParams extends z.ZodTypeAny = z.ZodTypeAny,
  SBody extends z.ZodTypeAny = z.ZodTypeAny,
  SQuery extends z.ZodTypeAny = z.ZodTypeAny,
>(
  schema: { params?: SParams; body?: SBody; query?: SQuery },
  fn: (
    req: ValidatedRequest<SParams, SBody, SQuery>,
    res: Response,
    next: NextFunction
  ) => Promise<void>
) => {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (schema.params) req.params = schema.params.parse(req.params) as typeof req.params;

      if (schema.query) {
        const parsedQuery = schema.query.parse(req.query);
        Object.defineProperty(req, "query", {
          value: parsedQuery,
          writable: true,
          configurable: true,
        });
      }

      if (schema.body) req.body = schema.body.parse(req.body === undefined ? {} : req.body);

      await fn(req as ValidatedRequest<SParams, SBody, SQuery>, res, next);
    } catch (error) {
      if (error instanceof z.ZodError) {
        next(
          new ValidationError(
            "Validation failed",
            error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`)
          )
        );
      } else {
        next(error);
      }
    }
  };
};
