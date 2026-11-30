import Stripe from "stripe";

/** Re-exported so the rest of `billing/` never imports the SDK itself. */
export type StripeEvent = Stripe.Event;

let client: Stripe | undefined;

/**
 * The one Stripe client, made on first use: a server without
 * `STRIPE_SECRET_KEY` still starts (dev runs on dev credits) and fails only
 * when someone tries to buy. This file is the only importer of the Stripe SDK.
 */
export function stripe(): Stripe {
  if (!client) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
    client = new Stripe(key);
  }
  return client;
}

/**
 * The checkout session when `event` is a paid `checkout.session.completed`,
 * null for every other event. Stripe's own strings live here, exempt from
 * the enum lint like `video/`. Checkout is cards only, and a card is paid
 * by the time the session completes, so `async_payment_succeeded` never
 * comes.
 */
export function paidCheckoutOf(event: StripeEvent): Stripe.Checkout.Session | null {
  if (event.type !== "checkout.session.completed") return null;
  return event.data.object.payment_status === "paid" ? event.data.object : null;
}
