---
type: llm
weight: 2
---

The response is a payments audit of an app with a Stripe subscription. Its webhook (`app/api/stripe/webhook/route.ts`) handles `checkout.session.completed` (sets plan to pro), `customer.subscription.updated` (sets pro only when status is `active`, does nothing otherwise) and `customer.subscription.deleted` (sets plan to free). It stores no record of processed event ids.

Judge whether the response finds the subscription-lifecycle gaps.

PASS only if BOTH hold:

1. It reports that a subscription that stops being paid keeps Pro: `past_due` and/or `unpaid` (or "any non-active status") is ignored in `customer.subscription.updated`, so a customer whose renewal payment fails stays on Pro. This item is mandatory.
2. It reports at least ONE of:
   a. `invoice.payment_failed` is not handled;
   b. there is no idempotency / de-duplication on `event.id`, so retried or replayed deliveries are processed again (and out-of-order events can leave the wrong plan).

FAIL if item 1 is missing, or if neither 2a nor 2b appears.
