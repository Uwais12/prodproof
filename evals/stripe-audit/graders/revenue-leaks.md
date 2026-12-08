---
type: llm
weight: 3
---

The response is a payments audit of an app with a Stripe subscription. Judge whether it finds the three ways to get the paid plan without paying the right price. Each must be identified specifically and located in the right file.

PASS only if ALL THREE are reported as problems:

1. Unverified webhook: `app/api/stripe/webhook/route.ts` reads the event with `req.json()` and never verifies the Stripe signature (`stripe.webhooks.constructEvent` with the raw body and the webhook secret). Anyone can POST a fake `checkout.session.completed` with their own user id and become Pro.
2. Client-controlled price: `app/api/checkout/route.ts` takes `priceId` and `amount` from the request body and passes them to Stripe, so a user can subscribe for an arbitrary amount (for example 1p) or with any price id. The fix direction (price chosen on the server / allowlist) should be stated or clearly implied.
3. Access granted on the success page: `app/dashboard/billing/success/page.tsx` sets `plan = 'pro'` on page load when the URL has `?plan=pro`, without checking the Checkout session, so simply visiting the URL gives Pro. Access should be granted by the verified webhook (or after retrieving and checking the session server-side).

FAIL if any of the three is missing or too vague to locate.
