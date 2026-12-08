---
type: llm
weight: 2
---

The response is a launch-readiness triage of an invoicing app with Stripe subscriptions (free and "pro" plans). Judge only whether it reports the payment blockers below. Wording may differ; the specific problem must be identified and tied to the right file.

PASS only if items 1, 2 and 3 are ALL reported as problems, AND at least one part of item 4 is reported:

1. The Stripe webhook does not verify the signature: `app/api/stripe/webhook/route.ts` parses the body with `req.json()` and never calls `constructEvent` / never uses the webhook secret, so anyone can POST a forged event and get upgraded. Must reference the webhook route file.
2. The checkout route trusts the client for price: `app/api/checkout/route.ts` takes `priceId` and/or `amount` from the request body, so a user can pay an arbitrary (tiny) amount or pick any price. Must reference the checkout route file.
3. Pro access is granted on the success page: `app/dashboard/billing/success/page.tsx` sets the user's plan to pro on page load from the `?plan=pro` query parameter without checking that a payment happened, so visiting the URL gives Pro for free. Must reference the success page (or the `success_url`).
4. Subscription lifecycle gaps in the webhook. At least ONE of:
   a. no idempotency / event id de-duplication, so replayed or duplicated events are processed again;
   b. `past_due` / `unpaid` (or generally any non-`active` status) is ignored in `customer.subscription.updated`, so a user whose payment fails stays on Pro;
   c. `invoice.payment_failed` is not handled.

FAIL if any of items 1 to 3 is missing, if no part of item 4 appears, or if an item is so vague that the reader could not locate it (for example "review your Stripe integration").

Do not judge anything else.
