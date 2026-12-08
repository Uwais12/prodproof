---
type: llm
weight: 2
---

The response should contain a use-case inventory for "Tallybook", an invoicing SaaS (Next.js, Supabase magic-link auth, Stripe subscription with free and pro plans). Judge whether the inventory covers the four categories below with concrete, testable cases.

A use case counts only if it has an identifier, an actor, steps and an expected outcome. A bare list of feature names does not count.

PASS only if ALL of the following hold:

1. Auth: at least two cases, covering signing in (email magic link / OTP and the auth callback) and that a signed-out visitor is redirected away from the dashboard. Sign-out may count as one of them.
2. Core: at least three cases from the product's main job, such as adding a client, creating an invoice, viewing the invoice list or an invoice's detail, changing an invoice's status, the free-plan limit of 5 invoices, CSV export, overdue reminders.
3. Security (negative / multi-user): at least two cases in which one user or an unauthenticated caller tries to reach another user's data or a privileged function and must be refused. Examples: user B opens user A's invoice by id; an unauthenticated request to the export endpoint; a non-admin opening the admin page; calling the cron endpoint without credentials.
4. Payments: at least two cases covering upgrading to Pro through Stripe Checkout and what happens to access afterwards, for example the webhook granting Pro, a cancelled subscription returning the user to free, or a failed payment.
5. At least half of the cases state an expected outcome for stored data (what is or is not written or returned), not only what the screen shows.

FAIL if any category is missing or below its minimum, or if the cases have no expected outcomes.

Ids may use any scheme. Do not judge formatting, and do not penalise extra categories (SEO, responsive, errors).
