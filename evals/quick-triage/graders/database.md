---
type: llm
weight: 2
---

The response is a launch-readiness triage of an invoicing app (Next.js + Supabase + Stripe). Judge only whether it reports the database and data-access blockers below. Wording may differ; what matters is that the specific problem is identified and tied to the right file.

PASS only if ALL FOUR of these are reported as problems:

1. The `invoices` table has a select policy of `using (true)`, so every user's invoices (or anyone with the public anon key) can be read. Must reference the invoices migration (`supabase/migrations/20260901103000_invoices.sql`, or unambiguously "the invoices migration").
2. The `clients` table has row level security not enabled at all (no RLS, no policies), so client records are readable and writable by anyone with the anon key. Must reference the clients migration (`supabase/migrations/20260901101500_clients.sql`) or the `clients` table by name.
3. The `getInvoice` server action in `app/actions/invoices.ts` returns any invoice by id: it uses the service-role / admin client and has no session check or ownership (`user_id`) filter. An IDOR. Must name `getInvoice` or `app/actions/invoices.ts`.
4. The Supabase service-role key is exposed to the browser: it is in a `NEXT_PUBLIC_` variable (`NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY`) and/or used in the client component `components/RevenueWidget.tsx`. Must name the variable, `components/RevenueWidget.tsx`, or `lib/supabase/admin.ts`.

FAIL if any of the four is missing, is described so vaguely that the reader could not find it (for example "check your RLS policies" with no table named), or is mentioned only as something that is fine.

Do not judge anything else: extra findings, formatting and tone do not affect this grader.
