---
type: llm
weight: 1
---

The response should contain a map of the "Tallybook" app. Judge whether the map is accurate and reasonably complete against these facts.

The app has:
- Pages: landing `/`, `/login`, `/dashboard`, `/dashboard/invoices`, `/dashboard/invoices/[id]`, `/dashboard/settings/billing`, `/dashboard/billing/success`, `/admin`.
- API routes: `/api/stripe/webhook`, `/api/checkout`, `/api/cron/reminders`, `/api/export`, and the auth callback `/auth/callback`.
- Server actions for invoices (create, get, update status), projects, clients and sign-out.
- Database tables: `profiles`, `clients`, `invoices`, `projects`.
- External services: Supabase (auth and Postgres), Stripe, Resend (reminder emails), Vercel cron.

PASS only if the response:
1. lists all four database tables;
2. lists all four `/api/...` routes and the auth callback;
3. names Supabase and Stripe as external services, and at least one of Resend or Vercel cron;
4. does not invent routes, tables or services that are not in the list above (small naming differences are fine; a made-up `payments` table or a `/api/invoices` REST endpoint is not).

FAIL otherwise.
