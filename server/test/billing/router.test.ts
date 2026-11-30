import { jest } from "@jest/globals";
import type Stripe from "stripe";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { stripe } from "../../src/billing/stripe.js";
import { User } from "../../src/users/model.js";
import { SESSION_COOKIE, signSession } from "../../src/utils/auth.js";
import { useMongo } from "../setup/mongo.js";

process.env.SESSION_SECRET = "test-secret-at-least-thirty-two-bytes";
process.env.STRIPE_SECRET_KEY = "sk_test_unused";
process.env.CLIENT_ORIGIN = "http://localhost:5173";

useMongo();

it("opens a checkout for the starter pack, tagged with the user and its credits", async () => {
  const user = await User.create({ email: "a@test.invalid", passwordHash: "unused" });
  const cookie = `${SESSION_COOKIE}=${await signSession(user._id)}`;
  const create = jest.spyOn(stripe().checkout.sessions, "create").mockResolvedValue({
    id: "cs_test",
    url: "https://checkout.stripe.com/x",
  } as Stripe.Response<Stripe.Checkout.Session>);
  const res = await request(createApp())
    .post("/api/billing/checkout-session")
    .set("Cookie", cookie)
    .send({ packId: "starter" });
  expect(res.status).toBe(201);
  expect(res.body).toEqual({ url: "https://checkout.stripe.com/x" });
  expect(create.mock.calls[0]?.[0]).toMatchObject({
    client_reference_id: user._id.toHexString(),
    metadata: { credits: "40" },
  });
});
