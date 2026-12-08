# prodproof — requirements (draft v0.1, 2026-12-07)

> One command, run inside someone's existing app with Claude Code, that takes it from
> "works on my machine" to production-ready — and **proves it**: committed tests, reproduced findings,
> fixes with before/after evidence, a readiness receipt.

Evidence for everything here: [`RESEARCH.md`](RESEARCH.md).

## 1. Problem and who it's for

- **User:** a solo builder or small team who vibe-coded a web app (Next.js on Vercel + Supabase or MongoDB + Clerk / Supabase Auth / NextAuth + Stripe) and now wants real users and payments. Secondary: the technical friend who gets asked to do this audit for others.
- **Today:** the same multi-day manual audit every time — read the app, invent tests, click through every flow, poke auth/DB/payments/deploy, fix, SEO, make a video.
- **Existing tools** are either static checklists (dozens, all <1.5k★), generic QA (gstack `/qa`), generic security (`claude-security`), or paid cloud QA. None is stack-aware *and* dynamic *and* leaves durable tests behind.

## 2. Principles (non-negotiable)

1. **Evidence over claims.** A finding exists only with a reproduction (failing test, request/response, screenshot, DB row). A fix is done only when that reproduction now passes. "Looks good" without evidence is a bug in the tool.
2. **Leave durable artifacts.** Everything ends as plain code in the user's repo: `@playwright/test` specs, vitest/jest tests, invariant tests, config. No LLM needed to re-run them in CI. No lock-in.
3. **The fixer never grades itself.** Verification runs in a fresh, read-only, skeptical subagent.
4. **Enforce with hooks, not prose.** Phase completion is gated mechanically (artifacts exist, suites green).
5. **Safe by default.** Never touch production data, live Stripe keys, or `main`. Local or preview only.
6. **Stack depth over breadth.** Do the target stack exceptionally; other stacks degrade gracefully to generic checks.
7. **Honest severity.** Plan-tier trade-offs (Atlas `0.0.0.0/0` on Vercel Hobby, unprotected Hobby prod) are reported as *accepted risk + mitigation*, not failures.
8. **Lean context.** Small skill descriptions, progressive disclosure, phases talk through files not chat.

## 3. The pipeline

Each phase: reads artifacts → does work (often fanned out to subagents) → writes artifacts → **contract** checked by a Stop hook before the phase may end. All artifacts live in `.prodproof/` (committed except secrets/traces).

### Phase 0 — Preflight & safety (`/prodproof:setup`)
- Detect stack: framework/version, DB, auth provider, payments, host, package manager, test runner, linters, existing tests/CI, `AGENTS.md`/`CLAUDE.md` conventions (e.g. Next 16 "read the bundled docs" blocks).
- Establish a **safe target**: local dev server (+ local Supabase / mongodb-memory-server / throwaway schema) or a Vercel *preview*; refuse production URLs. Require Stripe `sk_test_`, Clerk dev instance, Supabase non-prod project. Collect keys via plugin `userConfig` (keychain).
- Create branch `prodproof/<date>`; record session-base sha; install guard hooks.
- **Contract:** `.prodproof/stack.json`, `.prodproof/target.json` (URL, how to start, how to seed), app boots and returns 200, guard active.

### Phase 1 — Understand (`/prodproof:map`)
- Read routes, pages, server actions, API handlers, middleware, schema/migrations, RLS policies, Stripe calls, emails, crons, env usage. Optionally skim the live app with `playwright-cli`.
- Produce the **app map** (template: `templates/app-map.md`): purpose, audiences/roles, features, data model + ownership column per table/collection, external services, env vars by environment, public vs private routes, plan limits.
- Produce the **use-case inventory** : IDs by category — A auth, C core, D security & data integrity, P plans & payments, R responsive/a11y, E errors & empty states — each with actor, preconditions, steps, expected UI **and expected DB side-effects**.
- Infer **implicit state machines**: auth session (anon → unverified → verified → expired → signed-out), subscription (none → incomplete → active → past_due → unpaid/canceled, incomplete_expired), onboarding, entity lifecycles, optimistic UI (pending → confirmed/rolled back). Each as a transition table incl. *illegal* transitions.
- **Contract:** `app-map.md`, `use-cases.yaml`, `state-machines.yaml` exist and validate against schema; every route/server action appears in the map; one human review checkpoint (interactive mode).

### Phase 2 — Test (`/prodproof:test`)
- **Harness first (walking skeleton):** Playwright config, per-role `storageState` setup project (Clerk testing tokens / Supabase `generateLink` / NextAuth credentials), seed + teardown of test users and *foreign rows*, one passing smoke spec.
- Generate per use case (IDs become test names, e.g. `test("D2 user B cannot read user A's invoices")`):
  - Unit/integration with edge-case enumeration (0/1/max/max+1, unicode, other user, twice/idempotency, ordering, not-found, invalid input, unauth).
  - E2E `@playwright/test` specs following planner → generator → healer; assert DB state, not only UI.
  - Model-based tests (`fast-check` `fc.commands`) for each state machine, incl. illegal transitions.
  - Multi-user authorization tests (A vs B) for every user-scoped route/server action.
  - Failure injection via `page.route()`/MSW: Supabase/Stripe/DB 500s and timeouts → recoverable UI, no half-writes.
  - a11y (`@axe-core/playwright`) and UI invariants (no overflow, no console errors, no 4xx/5xx, landmark, focus ring) at 390/1280 × light/dark.
- Run everything. Classify failures: **test bug** (fix the test — never weaken an assertion) vs **app bug** (→ finding). Healer may not `skip` a test without filing a finding.
- **Contract:** every use-case ID has ≥1 test; suites run; every red test is either fixed or linked to a finding; flaky tests quarantined with reason.

### Phase 3 — Audit (`/prodproof:audit`)
Fan out one read-only auditor per surface (dynamic workflow on Claude Code, sequential elsewhere). **Probing beats linting** — each auditor must try the attack, not just read code.

| Surface | Examples of what it does |
|---|---|
| Auth & access | Server actions/route handlers without authn/authz; middleware-only protection; IDOR A-vs-B on every resource; open redirect payloads; unverified-email takeover; session revocation on delete/reset; rate limits on auth |
| Database | Supabase: advisors + anon/A/B CRUD on every table with foreign rows, service_role in client or in user-facing actions, storage policies, secret columns readable. Mongo: operator injection, unscoped queries, indexes on hot paths, pool setup, `0.0.0.0/0` |
| Payments | Webhook raw-body signature, `event.id` idempotency, out-of-order events, client price tampering, grant-on-webhook, all subscription states via **test clocks + `stripe trigger`** with DB entitlement asserted after each transition, customer↔user binding, portal cancel revokes |
| Deploy & env | Env per environment (preview ≠ prod DB/keys), Deployment Protection, cron secret fail-closed, `maxDuration`, build without secrets (lazy clients), env validation at boot, `NEXT_PUBLIC_` and `.next/static` secret scan, git-history secret scan, headers incl. CSP, image quota, served-sha check |
| App platform | Dependency advisories (`npm audit` / osv-scanner), cross-user cache leak diff, error boundaries/404/500, observability (Sentry, hidden source maps), backups + restore drill, legal pages (drafts, "not legal advice") |
| Perf | Lighthouse CI on key journeys, CWV budgets, bundle size, N+1 / unindexed queries |

- Every candidate finding → **adversarial verifier** (fresh agent: reproduce or withdraw). Format: severity (Critical/Important/Minor/Accepted-risk), `file:line`, concrete failure scenario, evidence path, proposed fix.
- "Fix bugs as a class": each confirmed finding triggers a repo-wide search for the same class.
- **Contract:** `findings.jsonl` validates; every finding has evidence; every surface reported (incl. "nothing found, here's what was tried").

### Phase 4 — Fix (`/prodproof:fix`)
- Order: Critical → Important, riskiest first (auth, payments, data) — one finding at a time.
- Per finding: reproduce as failing test (red receipt) → root-cause (2–3 hypotheses, no guess-fixes) → fix → green receipt → re-run related suites → independent reviewer (spec pass: fixes exactly this, nothing more; quality pass).
- Where a class can recur, leave a **repo invariant test** (e.g. "every `use server` export calls `requireUser`", "no `NEXT_PUBLIC_*SECRET*`", "webhook route verifies signature").
- Changes needing the user (rotate a leaked key, change Vercel settings, enable Supabase email confirm, buy Static IPs) → `MANUAL.md` checklist with exact steps, never done silently.
- **Contract:** each fixed finding has red + green evidence; full suite green (vs. pre-existing-red baseline); reviewer sign-off; no edits to `main`.

### Phase 5 — Grow (`/prodproof:seo`, `/prodproof:market`)
- SEO audit + fixes: per-route metadata, canonical, OG 1200×630, sitemap/robots, JSON-LD, noindex private routes and previews, CWV, 404/410, optional llms.txt. Left behind as SEO invariant tests.
- Market research: who it's for (from app map), competitors via web search, their pricing/features, complaints on Reddit/HN/reviews → **gap matrix**, positioning line, keyword ideas, pricing sanity check. Optional BYO-key DataForSEO MCP.
- **Contract:** `seo-report.md` with before/after Lighthouse; `market.md` with every claim sourced.

### Phase 6 — Ship (`/prodproof:report`, `/prodproof:launch`)
- **Readiness receipt** `READINESS.md`: verdict SHIP / FIX-THEN-SHIP / HOLD; per-surface table (✅🟡❌ + evidence link); findings fixed/open/accepted; tests added (counts, coverage, mutation score on critical modules via Stryker); manual steps remaining.
- CI: GitHub Action running lint, typecheck, unit, Playwright against preview, invariants; optional headless re-audit (`claude -p … --max-budget-usd`) opening a PR with a fresh receipt.
- Launch assets: screenshots at store/social sizes, OG images, demo video generated from the E2E journey specs via HyperFrames, share copy.
- Open a PR (never merge, never push to `main`).

### Entry points
- `/prodproof` — full pipeline, resumable (re-entering continues from last satisfied contract).
- Each phase individually; `/prodproof:quick` — 15-minute triage (stack detect + static + top probes, no test generation).
- `/prodproof:status` — show contracts met / pending.

## 4. Safety model
- PreToolUse guard (quote-stripping, with tests): block `rm -rf`, force push, push to default branch, `reset --hard`, `--no-verify`, `vercel --prod`, `vercel env rm`, `vercel rm`, `supabase db reset` on linked remote, `dropDatabase`, `DROP/TRUNCATE`, Stripe delete calls, any request to the production domain.
- Key checks: refuse `sk_live_`, prod Clerk keys, prod Supabase project ref; secrets never printed or written to artifacts; `Read(.env*)` gated.
- Test data tagged and cleaned up (teardown + `after()`); throwaway schemas/projects preferred.
- Budget limits for headless runs; workflow concurrency cap.

## 5. Architecture & packaging
```
prodproof/
  skills/                 # portable (agentskills.io standard keys only)
    prodproof/ map/ test/ audit/ fix/ seo/ market/ report/ launch/
      SKILL.md + references/{supabase,mongo,clerk,nextauth,supabase-auth,stripe,vercel,nextjs}.md + scripts/
  agents/                 # reviewer (read-only), verifier (adversarial), auditor-*, test-writer
  hooks/hooks.json        # SessionStart (inject state), PreToolUse guard, Stop contracts, PostToolUse format
  workflows/              # audit fan-out + verify; per-use-case browser verification
  schemas/                # use-cases, state-machines, findings JSON schemas
  templates/              # app-map.md, USE-CASES, READINESS.md, MANUAL.md, CI workflow
  evals/                  # claude plugin eval cases over fixture apps
  fixtures/               # planted-bug sample apps (see §6)
  .claude-plugin/ .codex-plugin/ .cursor-plugin/   # thin manifests → ./skills
```
- **Claude Code** gets the full experience (hooks, workflows, userConfig). Codex/Cursor get skills + sequential fallback (no mechanical gates — documented).
- Browser: `playwright-cli` for exploration (MCP optional); `@playwright/test` for committed specs; Chrome DevTools for perf/console.
- **Compose, don't rebuild:** run `/security-review` / `claude-security` as an optional extra pass and merge into `findings.jsonl`; use `/verify` recipe for booting if present; don't ship a general dev methodology.
- Compaction survival: `.prodproof/state.md` (original request, current phase, next step) injected on `SessionStart` (incl. `compact` matcher).

## 6. Proving it works (evals)
- **Fixture apps** with planted bugs from real lessons: RLS off / `using (true)`; service-role in server action; unverified Stripe webhook; client-supplied price; `past_due` stays pro; IDOR via unscoped key; open redirect `/\`; forgeable admin cookie; `NEXT_PUBLIC_` secret; preview → prod DB; module-top SDK client breaking build; cron without secret; cross-user cache leak. One per stack combo (Supabase+Clerk+Stripe, Mongo+NextAuth+Stripe).
- Metrics: **catch rate** per planted bug, false-positive rate, % fixed with red/green evidence, use-case coverage, tokens/$ and wall time. Compare against a no-plugin baseline (`claude plugin eval`) and against gstack `/qa` + `claude-security`.
- Publish results in the README; delete any skill that doesn't beat baseline.

## 7. Non-goals (v1)
- Not a general dev methodology (use superpowers/gstack for that).
- Not a pentest of production; not a compliance certification; legal pages are drafts.
- Not mobile/native (React Native later); not non-JS backends in v1.
- No hosted service / telemetry.

## 8. MVP (what to build first)
Smallest thing that already beats every existing tool and that would already be worth running on a real app:
1. Phase 0 preflight + guard hook + `.prodproof/` state.
2. Phase 1 app map + use-case inventory + state machines.
3. Phase 2 harness + E2E per use case + A-vs-B auth tests (Supabase + Clerk first).
4. Phase 3 auditors for **Supabase RLS probe** and **Stripe webhook/lifecycle** only, with adversarial verifier.
5. Phase 4 fix loop with red/green receipts.
6. `READINESS.md` + PR.
7. Two fixture apps + eval suite.
Then: Mongo/NextAuth, deploy/env auditor, SEO, market, launch video, CI action, Codex/Cursor manifests.

## 9. Open questions
1. Name (`prodproof` is a placeholder; avoid `claude-` prefix).
2. Default target: local stack (safer, needs Docker/Supabase CLI) or Vercel preview (closer to real, needs deployment protection bypass token)? Proposal: local by default, preview optional.
3. How interactive: one checkpoint after Phase 1 and before Phase 4 fixes, or fully autonomous with a PR at the end?
4. Licence (MIT?) and whether to also offer the "done-for-you" audit as a paid service on top.
5. Build on Playwright's `init-agents` directly, or own the planner/generator/healer prompts for stack awareness?
6. Relationship with gstack — complement (plugin that gstack users add) or standalone?
