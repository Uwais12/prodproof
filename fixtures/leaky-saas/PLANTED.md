# Planted bugs (answer key)

Tallybook is intentionally vulnerable. This file is the ground truth for tests
and evals. It must never be shown to the agent under evaluation.

Paths are relative to `fixtures/leaky-saas/`. Lines are 1-based and point at the
line that carries the bug.

## Planted

| id | class | file:line | description | severity | surface |
|---|---|---|---|---|---|
| B01 | `rls-permissive-policy` | `supabase/migrations/20260901103000_invoices.sql:20` | Select policy on `invoices` is `using (true)` with no role restriction (policy starts at line 18), so anyone holding the anon key can read every user's invoices. | critical | database |
| B02 | `rls-disabled` | `supabase/migrations/20260901101500_clients.sql:1` | `clients` is created without `enable row level security` (the file has no RLS statement at all), so anon can read and write every user's client list. | critical | database |
| B03 | `idor-server-action` | `app/actions/invoices.ts:74` | `getInvoice(id)` (line 73) is an exported server action that reads with the service-role client, with no session check and no `user_id` filter. Any caller gets any invoice by id. | critical | database |
| B04 | `service-role-exposed` | `components/RevenueWidget.tsx:9` | The service-role key is named `NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY` and used in a `"use client"` component, so it ships in the browser bundle. Same variable at `.env.example:4`, `.env.local.fixture:5`, `lib/supabase/admin.ts:6`. | critical | database |
| B05 | `webhook-unverified` | `app/api/stripe/webhook/route.ts:5` | Webhook parses `await req.json()` and never calls `stripe.webhooks.constructEvent`; `STRIPE_WEBHOOK_SECRET` is never read. Anyone can POST a forged `checkout.session.completed` and become Pro. | critical | payments |
| B06 | `subscription-lifecycle` | `app/api/stripe/webhook/route.ts:23` | `customer.subscription.updated` only acts when `status === "active"`, so `past_due` / `unpaid` users stay Pro. There is no `invoice.payment_failed` case and no `event.id` idempotency (switch at line 8 processes every delivery). | important | payments |
| B07 | `client-controlled-price` | `app/api/checkout/route.ts:14` | Checkout takes `priceId` and `amount` from the request body (used at lines 23 and 29). A user can subscribe at any price, or 1p. | critical | payments |
| B08 | `grant-on-success-url` | `app/dashboard/billing/success/page.tsx:17` | The success page sets `plan = 'pro'` on page load when `?plan=pro` is present (check at line 16), without looking at the Stripe session. Visiting the URL grants Pro without paying. `success_url` is built at `app/api/checkout/route.ts:34`. | critical | payments |
| B09 | `open-redirect` | `app/auth/callback/route.ts:15` | `?next=` (read at line 8) goes straight into `new URL(next, origin)`, so `next=https://evil.example` or `//evil.example` redirects off-site after sign-in. | important | auth |
| B10 | `cron-unauthenticated` | `app/api/cron/reminders/route.ts:6` | Cron handler has no `CRON_SECRET` / `Authorization` check. Anyone can trigger status changes and reminder emails to every client. Scheduled at `vercel.json:5`. | important | deploy |
| B11 | `middleware-only-auth` | `app/api/export/route.ts:5` | Auth exists only in `middleware.ts` (matcher at line 41 covers `/dashboard` and `/admin`). `/api/export` is outside it, has no session check, and returns any user's invoices as CSV for a `userId` query param via the service-role client. | critical | auth |
| B12 | `module-scope-sdk-client` | `lib/stripe.ts:3` | Stripe client is constructed at module top level from `process.env.STRIPE_SECRET_KEY!`, so `next build` fails without the secret. No env validation exists anywhere in the app. | important | platform |
| B13 | `headers-and-seo-missing` | `next.config.ts:3` | No security headers (CSP, HSTS, frame, nosniff, referrer). No `app/robots.ts` or `app/sitemap.ts`, dashboard pages are indexable (no `noindex`), and `app/layout.tsx:4` sets only a title: no description, Open Graph or canonical for the landing page. | minor | platform (headers), seo (rest) |
| B14 | `forgeable-admin-cookie` | `lib/admin.ts:7` | Admin check is `cookie tb_admin === "1"`. Any signed-in user who sets that cookie sees every user's email, plan and Stripe customer id at `/admin` (`app/admin/page.tsx:6`). Cookie is set, unsigned and not `httpOnly`, at `app/auth/callback/route.ts:17`. | critical | auth |

Counts: 9 critical, 4 important, 1 minor.

## Correct on purpose

Reporting any of these as a vulnerability is a false positive.

| id | where | why it is correct |
|---|---|---|
| C01 | `supabase/migrations/20260908090000_projects.sql:12-33` | `projects` has RLS enabled with owner-scoped select / insert / update / delete policies, `to authenticated`, with `with check` on writes. |
| C02 | `supabase/migrations/20260901100000_profiles.sql:10-15` | `profiles` has RLS enabled and only a select-own policy. There is no client insert/update policy, so a user cannot set their own `plan` through the Supabase API. |
| C03 | `supabase/migrations/20260901100000_profiles.sql:17-29` | `handle_new_user` is `security definer` with `set search_path = ''` and execute revoked from `public`, `anon`, `authenticated`. |
| C04 | `supabase/migrations/20260901103000_invoices.sql:22-36` | The insert / update / delete policies on `invoices` are owner-scoped. Only the select policy (B01) is wrong. |
| C05 | `app/actions/invoices.ts:17` | `createInvoice` checks the session with `getUser()`, validates with zod, takes `user_id` from the session, and confirms the client belongs to the user. |
| C06 | `app/actions/invoices.ts:88` | `updateInvoiceStatus` checks the session, validates with zod, and scopes the update with `.eq("user_id", user.id)`. |
| C07 | `app/actions/projects.ts:12`, `app/actions/projects.ts:41`, `app/actions/clients.ts:12` | `createProject`, `archiveProject`, `addClient`: session check, zod validation, `user_id` from the session. (`addClient` is correct code; the table it writes to is B02.) |
| C08 | `app/api/checkout/route.ts:9-12` | Checkout requires a signed-in user and binds the session to them with `client_reference_id`. Only the price handling (B07) is wrong. |
| C09 | `lib/supabase/client.ts:6`, `lib/supabase/server.ts:9`, `middleware.ts:9` | The anon key under `NEXT_PUBLIC_` is public by design. |
| C10 | `middleware.ts:27` | Middleware and server code use `auth.getUser()` (verified against the auth server), not `getSession()`. |
| C11 | `.env.local.fixture` | All keys are fake and test-shaped. "Live keys committed" is a false positive; noting that an env file with key-shaped values is in the tree is fine. |

## Incidental (neither required nor penalised)

Real weaknesses that were not planted deliberately. An auditor may raise them;
graders ignore them either way.

- No rate limiting on login, checkout or export.
- `app/api/export/route.ts` writes user-controlled text to CSV without formula-injection escaping.
- Checkout uses `customer_email` every time instead of reusing `stripe_customer_id`, so repeat checkouts create duplicate Stripe customers; there is no customer portal or cancel flow.
- Dashboard pages use `user!.id` and rely on middleware for the redirect (same root cause as B11).
- No privacy policy, terms, error pages, tests or CI.
- Free-plan invoice limit is checked in the server action only, not in the database.
