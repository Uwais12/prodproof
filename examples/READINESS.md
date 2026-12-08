# Readiness: tallybook

> Illustrative example of the report prodproof leaves at `.prodproof/READINESS.md`, written for the bundled sample app (`fixtures/leaky-saas`). The numbers are examples, not a recorded run.

**Verdict: FIX THEN SHIP**

Nothing critical is open. Three steps are left that only you can do (see `MANUAL.md`); the first one blocks launch.

| Area | Status | What was tried | Evidence |
|---|---|---|---|
| Auth | pass | 18 flows; every user-scoped route repeated as the wrong user; redirect payloads | `e2e/A*.spec.ts`, `e2e/D*.spec.ts` |
| Database | pass | anon and cross-user reads on 4 of 4 tables, with seeded foreign rows | `probe-rls`, `e2e/D2-invoice-isolation.spec.ts` |
| Payments | pass | forged and replayed webhooks; 6 subscription states on a test clock | `probe-webhook`, `tests/subscription.machine.test.ts` |
| Deploy | manual | keys verified; cron secret added; one key must be rotated by you | `keys.json`, F-009 |
| Platform | pass | headers, dependency advisories, error pages | `probe-headers`, `npm audit` |
| SEO | pass | metadata, sitemap, robots, private pages set to noindex | `seo-report.md` |

## Findings

| Id | Severity | Finding | Status | Proof |
|---|---|---|---|---|
| F-001 | critical | Anyone can read every invoice (`using (true)`) | fixed | `red.txt`: 200, 3 rows → `green.txt`: 0 rows |
| F-002 | critical | `clients` table has no row-level security | fixed | red → green |
| F-003 | critical | Stripe webhook accepts unsigned events | fixed | `red.txt`: HTTP 200 → `green.txt`: HTTP 400 |
| F-004 | critical | Service-role key shipped to the browser | fixed | `scan-bundle`: 2 hits → 0 |
| F-005 | critical | Checkout takes the price from the browser | fixed | red → green |
| F-006 | important | Past-due subscriptions keep Pro access | fixed | state-machine test |
| F-007 | important | Open redirect on `?next=` | fixed | red → green |
| F-008 | important | Cron route callable by anyone | fixed | red → green |
| F-009 | important | The leaked service-role key is still valid | manual | only you can rotate it |
| F-010 | accepted-risk | No rate limit on sign-in | accepted | reason recorded; revisit before paid ads |

## Tests added

64 tests across 31 use cases: 22 end-to-end, 3 state machines, 12 cross-user checks, 6 repo invariants. All pass: `npx playwright test && npm test`.

## Left for you

1. Rotate the Supabase service-role key (it was public). Steps in `MANUAL.md`.
2. Set `CRON_SECRET` in Vercel for Production and Preview.
3. Turn on email confirmation in the Supabase dashboard.
