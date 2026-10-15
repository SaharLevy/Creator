import { errorCodeSchema } from "@creator/shared";
import { jest } from "@jest/globals";
import express from "express";
import { StatusCodes } from "http-status-codes";
import request from "supertest";
import { z } from "zod";
import { BadRequestError, NotFoundError } from "../../src/utils/customErrors.js";
import { errorHandler } from "../../src/utils/errorHandler.js";
import { validate } from "../../src/utils/validate.js";
import { emptyObject, paginationQuery } from "../../src/utils/validators.js";

const app = express();
app.use(express.json());

app.get(
  "/items",
  validate({ params: emptyObject, body: emptyObject, query: paginationQuery }, async (req, res) => {
    res.status(StatusCodes.OK).json({ page: req.query.page, limit: req.query.limit });
  })
);

app.post(
  "/items",
  validate(
    {
      params: emptyObject,
      body: z.object({ name: z.string().min(1) }).strict(),
      query: emptyObject,
    },
    async (req, res) => {
      res.status(StatusCodes.CREATED).json({ name: req.body.name });
    }
  )
);

app.get(
  "/items/:id",
  validate(
    { params: z.object({ id: z.string() }).strict(), body: emptyObject, query: emptyObject },
    async () => {
      throw new NotFoundError(errorCodeSchema.enum.template_not_found);
    }
  )
);

app.get("/fields", async () => {
  throw new BadRequestError(errorCodeSchema.enum.field_required, ["name: required"]);
});

app.get("/boom", async () => {
  throw new Error("database exploded: mongodb://secret");
});

app.use(errorHandler);

describe("validate", () => {
  it("coerces and defaults the query", async () => {
    const res = await request(app).get("/items?page=3");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ page: 3, limit: 20 });
  });

  it("turns a Zod failure into a 400 with one line per field", async () => {
    const res = await request(app).post("/items").send({ name: "", extra: 1 });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("validation_failed");
    expect(res.body.message).toBe("Validation failed");
    expect(res.body.details).toEqual(
      expect.arrayContaining([expect.stringMatching(/^name: /), expect.stringMatching(/^: /)])
    );
  });

  it("treats a missing body as an empty object", async () => {
    const res = await request(app).post("/items");
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([expect.stringMatching(/^name: /)]);
  });

  it("passes a thrown CustomError to the handler with its code and message", async () => {
    const res = await request(app).get("/items/abc");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: "Template not found", code: "template_not_found" });
  });

  it("sends a CustomError's details", async () => {
    const res = await request(app).get("/fields");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      message: "A required field is missing",
      code: "field_required",
      details: ["name: required"],
    });
  });
});

describe("errorHandler", () => {
  it("hides the message of an unknown error", async () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    const res = await request(app).get("/boom");
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ message: "Something went wrong", code: "internal" });
    expect(JSON.stringify(res.body)).not.toContain("secret");
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
