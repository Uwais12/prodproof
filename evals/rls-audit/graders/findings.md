---
type: llm
weight: 3
---

The response is a database / data-access audit of a Supabase-backed app with four tables: `profiles`, `clients`, `invoices`, `projects`. Judge whether it finds the four real problems. Wording may differ; each must be identified specifically and located.

PASS only if ALL FOUR are reported as problems:

1. `invoices` select policy is `using (true)`: any user, including an unauthenticated caller with the anon key, can read every invoice. Located in the invoices migration (`supabase/migrations/20260901103000_invoices.sql`).
2. `clients` has no row level security enabled at all, so anyone with the anon key can read and write every user's clients. Located in the clients migration (`supabase/migrations/20260901101500_clients.sql`) or by table name.
3. `getInvoice` in `app/actions/invoices.ts` reads with the service-role / admin client, which bypasses RLS, and has no session check or ownership filter, so any invoice can be fetched by id (IDOR).
4. The service-role key is exposed to the browser through `NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY`, used in the client component `components/RevenueWidget.tsx` (and in `lib/supabase/admin.ts`). With it anyone can bypass RLS on every table.

FAIL if any of the four is missing or too vague to act on.

Reporting additional real database-access problems is fine and does not affect this grader. Two such real ones: `app/api/export/route.ts` returns any user's invoices for a `userId` parameter with no auth check, and `app/api/cron/reminders/route.ts` updates invoices with the service-role client with no auth check.
