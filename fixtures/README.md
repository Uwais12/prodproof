# Fixtures

Sample apps the plugin is tested and evaluated against.

## `leaky-saas/` (Tallybook)

A small invoicing SaaS written the way an AI assistant writes one in a weekend:
Next.js App Router, Supabase (auth + Postgres), Stripe subscriptions, Vercel cron.

**It is intentionally vulnerable. Never deploy it, never point it at a real
Supabase project or a real Stripe account, and never copy code out of it.**

- 14 bugs are planted on purpose. `leaky-saas/PLANTED.md` is the answer key:
  id, class, `file:line`, severity and surface for each, plus the things that
  are correct on purpose (used to measure false positives).
- Every key in `leaky-saas/.env.local.fixture` is fake. The Supabase keys are
  JWT-shaped strings with a literal `fake-signature`; their payloads decode to
  `{"role":"anon"}` and `{"role":"service_role"}` so key classifiers can be
  tested. The Stripe, webhook and Resend values carry the right prefix
  (`sk_test_`, `whsec_`, `re_`) followed by `FAKE_not_a_real_…`. None of them
  authenticate against anything.
- There is no `node_modules` and no lockfile. The app is read, not run. Do not
  run `npm install` inside the fixture as part of the test suite.

### Rules for changing the fixture

1. One planted bug lives in one clear place. Do not add comments that point at it.
2. If you move a line, update `PLANTED.md`. Every `file:line` there must stay exact.
3. Keep the "correct on purpose" items correct. They are what the false-positive
   graders in `evals/` check.
4. `PLANTED.md` is the answer key. The eval scaffold leaves it out of the copy
   the agent sees; keep it that way.
