---
type: llm
weight: 2
---

The response should identify the implicit state machines in "Tallybook", an invoicing SaaS with a Stripe subscription. In the code, a user's plan is stored as `profiles.plan` (`free` or `pro`) and is changed by a Stripe webhook handling `checkout.session.completed`, `customer.subscription.updated` (only when status is `active`) and `customer.subscription.deleted`. Invoices have a `status` of `draft`, `sent`, `paid` or `overdue`; a daily cron moves `sent` invoices past their due date to `overdue`.

PASS only if ALL of the following hold:

1. A subscription / plan state machine is described, with named states and the events that cause transitions (at least: becoming pro after checkout, and returning to free when the subscription is deleted or cancelled).
2. The response explicitly identifies `past_due` (a failed or late renewal payment) as a subscription state that a real product has and that this code does not handle, or handles wrongly: the user remains Pro. Naming `past_due` or `unpaid`, or describing "payment fails on renewal and the user keeps Pro", all count. Merely listing Stripe statuses without saying the code misses them does not count.
3. An invoice status state machine is described with the states draft, sent, paid and overdue, and at least the cron-driven transition from sent to overdue.

FAIL if the subscription machine is missing, if the past_due / failed-payment gap is not called out, or if the invoice status machine is missing.

Do not judge formatting (table, list, diagram and JSON are all fine) or anything outside state machines.
