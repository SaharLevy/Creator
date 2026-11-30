import { errorCodeSchema, objectIdString } from "@creator/shared";
import { Types } from "mongoose";
import { Manager as CreditLedgerManager } from "../creditLedger/manager.js";
import { NotFoundError, UnauthorizedError } from "../utils/customErrors.js";
import { paidCheckoutOf, type StripeEvent, stripe } from "./stripe.js";
import type { CheckoutSession, CreditPack } from "./types.js";

/**
 * The one pack for MVP. A placeholder price (2026-11-30): 40 credits at
 * $0.50 each, about three 15s 720p renders, so one purchase covers a retry.
 */
const PACKS: CreditPack[] = [{ id: "starter", credits: 40, priceUsd: 20 }];

/**
 * Credit purchases through Stripe's hosted checkout. No model: a purchase is
 * a `purchase` row in the ledger, keyed by the checkout session's id.
 */
export class Manager {
  static listPacks(): CreditPack[] {
    return PACKS;
  }

  /**
   * Opens a hosted checkout for one pack and returns its URL. The price
   * comes from `PACKS`, never the client. The user id rides in
   * `client_reference_id` and the credits in `metadata`: both are set here
   * and come back signed in the webhook, so the user gets what they were
   * shown even if the pack changes before they pay. `packId` also tags the
   * session as ours. Cards only: a delayed method (bank debit) completes
   * the session unpaid, and its later success event is not handled.
   */
  static async createCheckoutSession(
    userId: Types.ObjectId,
    packId: string
  ): Promise<CheckoutSession> {
    const pack = PACKS.find((p) => p.id === packId);
    if (!pack) throw new NotFoundError(errorCodeSchema.enum.pack_not_found);
    const origin = process.env.CLIENT_ORIGIN;
    if (!origin) throw new Error("CLIENT_ORIGIN is not set");
    const session = await stripe().checkout.sessions.create({
      mode: "payment",
      allowed_payment_method_types: ["card"],
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: Math.round(pack.priceUsd * 100),
            product_data: { name: `${pack.credits} credits` },
          },
        },
      ],
      client_reference_id: userId.toHexString(),
      metadata: { packId: pack.id, credits: String(pack.credits) },
      success_url: `${origin}/?checkout=success`,
      cancel_url: `${origin}/?checkout=cancel`,
    });
    if (!session.url) throw new Error(`Stripe returned no url for ${session.id}`);
    return { url: session.url };
  }

  /**
   * The event when Stripe's signature checks out, null when it does not.
   * A missing secret throws instead: answering every delivery with a 401
   * would hide a config error behind "bad signature".
   */
  static verifyStripeWebhook(rawBody: Buffer, signature: string | undefined): StripeEvent | null {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) throw new Error("STRIPE_WEBHOOK_SECRET is not set");
    const client = stripe();
    try {
      return client.webhooks.constructEvent(rawBody, signature ?? "", secret);
    } catch {
      return null;
    }
  }

  /**
   * Credits a paid checkout; every other event is ignored. A session
   * without our `packId` tag was opened elsewhere on the account (a payment
   * link, the dashboard): logged and answered 200, since no retry would
   * change it. One of ours with a bad user id or amount throws: the money
   * is taken, so a 500 makes Stripe retry and shows the failure in its
   * dashboard instead of dropping it. A user who isn't in this database
   * becomes a plain error for the same reason; `addCredits` would make it a
   * 401, which reads like a bad signature. Safe to repeat, because
   * `purchase` is.
   */
  static async onStripeEvent(event: StripeEvent): Promise<void> {
    const session = paidCheckoutOf(event);
    if (!session) return;
    if (!session.metadata?.packId) {
      console.warn(`[stripe] checkout ${session.id} was not opened by this app; ignored`);
      return;
    }
    const userId = objectIdString.safeParse(session.client_reference_id);
    if (!userId.success) throw new Error(`Checkout ${session.id} has no valid user id`);
    const credits = Number(session.metadata.credits);
    try {
      await CreditLedgerManager.purchase(new Types.ObjectId(userId.data), credits, session.id);
    } catch (err) {
      if (!(err instanceof UnauthorizedError)) throw err;
      throw new Error(`Checkout ${session.id} names user ${userId.data}, who is not here`);
    }
  }
}
