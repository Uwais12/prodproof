---
name: audit
description: Phase 3 of prodproof. Attacks a local or preview copy of the app surface by surface - auth and access, database, payments, deploy and environment, platform, performance - by actually trying each exploit (anonymous and cross-user requests, forged Stripe webhooks, subscription lifecycle with test clocks, header and bundle scans, dependency advisories) rather than only reading code. Every suspected problem is independently reproduced by a skeptical verifier or withdrawn. Use after test, or when the user asks to "audit", "security check" or "find what is wrong with" their app.
---

# Audit - probe every surface, keep only what reproduces

## Goal

`.prodproof/findings.jsonl` holds only reproduced findings (`open`) or withdrawn ones, each `open` finding with evidence on disk, and `.prodproof/audit-coverage.json` says what was tried on every surface - including surfaces where nothing was found.

## Before you start

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" begin audit
```

Read `stack.json`, `target.json`, `app-map.md`, `use-cases.json` and `references/finding-format.md`. Make sure the target is running and the test phase's seed (userA, userB, foreign rows) is in place; the cross-user probes need it, and `probe-rls.mjs` reports an empty table as `inconclusive`. Candidates filed by the test phase are already in `findings.jsonl` and go through the verifier too.

## Steps

1. **Decide the surfaces.** Always: `auth`, `database`, `payments`, `deploy`, `platform`, `performance`. A surface is not applicable only when the stack has nothing there (no payments provider: `payments`).

2. **Fan out one `auditor` agent per applicable surface, in parallel.** Each prompt contains: the surface, the app root, `baseUrl`, the paths of the artifacts above, the reference files to read for this stack (full paths under this skill's `references/`), and the reminder that it must attempt each attack and never edit app code. Reference files by surface - pass only those matching `stack.json`:

   | Surface | References | Mechanical probes the auditor must run |
   |---|---|---|
   | `auth` | `nextjs.md` (Next.js) + one of `auth-clerk.md`, `auth-supabase.md`, `auth-nextauth.md`; any other provider or framework: `any-stack.md` | A-vs-B requests on every user-scoped route and server action; unauthenticated calls; open-redirect payloads |
   | `database` | `supabase.md`, `mongodb.md` or `firebase.md`; anything else: `any-stack.md` | `probe-rls.mjs` (Supabase); operator-injection and unscoped-query requests (MongoDB) |
   | `payments` | `stripe.md`; other providers: `any-stack.md` (webhook and price rules are the same) | `probe-webhook.mjs`; lifecycle with test clocks and `stripe trigger`; client price tampering |
   | `deploy` | `vercel.md`, `nextjs.md`; other hosts and frameworks: `any-stack.md` | `verify-keys.mjs`, `scan-bundle.mjs`, `probe-headers.mjs` |
   | `platform` | `platform.md`, `nextjs.md` | `npm audit` (or osv-scanner); cross-user cache diff; error pages |
   | `performance` | `nextjs.md` (performance section) | Lighthouse on key pages; bundle size; N+1 and unindexed queries |

   Script invocations (the auditors run these; all accept `--json`):
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/probe-rls.mjs" --jwt-b <userB access token> --owner-col user_id --a-id <userA id> --write-probes
   node "${CLAUDE_PLUGIN_ROOT}/scripts/probe-webhook.mjs" --url http://localhost:3000/api/webhooks/stripe [--secret <local whsec>]
   node "${CLAUDE_PLUGIN_ROOT}/scripts/probe-headers.mjs" --url http://localhost:3000
   node "${CLAUDE_PLUGIN_ROOT}/scripts/scan-bundle.mjs" --build-dir .next
   node "${CLAUDE_PLUGIN_ROOT}/scripts/verify-keys.mjs" --live
   npm audit --json
   ```
   If subagents are unavailable, do the surfaces yourself one at a time, following `agents/auditor.md` as the procedure.

3. **Probing beats linting.** A code smell is not a finding. For each suspicion the auditor sends the request, forges the event or advances the clock, and saves what came back. Payments in particular: walk `none → active → past_due → canceled` (plus `incomplete`, `unpaid` where the app can reach them) with a Stripe test clock and `stripe trigger`, and after each transition read the entitlement in the database. Duplicate and out-of-order delivery are yours to test (`probe-webhook.mjs` only sends harmless `prodproof.probe` events): deliver one real test event twice and two out of order with `stripe trigger` / `stripe events resend`, and assert the database after each.

4. **Collect candidates.** Auditors add findings with `findings.mjs add` (always `candidate`) and save dumps under `.prodproof/evidence/<id>/`. Check each has a concrete scenario (who, which request, what came back) and a `class`.

5. **Verify every candidate.** For each `candidate` (`findings.mjs list --status candidate`), start a fresh `verifier` agent with only the finding id and the app root - not the auditor's reasoning. It reproduces from scratch and sets `open` (with its own evidence file) or `withdrawn` (with a reason). Run verifiers in parallel. You do not promote findings yourself.

6. **Fix bugs as a class.** For every finding that became `open`, search the whole repo for the same class (every other server action without an owner check, every other table with the same policy shape, every other route trusting the same header). Each additional instance is a new candidate and goes through step 5.

7. **Accepted risks.** Plan-tier trade-offs are reported with severity `accepted-risk` and a mitigation, not as failures: MongoDB Atlas allowing `0.0.0.0/0` on Vercel without static IPs (mitigate with a least-privilege database user and a strong credential); no Deployment Protection on production on the Hobby plan. They still need evidence and verification.

8. **Things that cannot be checked from here** (dashboard settings, backups, DNS): record under `tried` as "not verified (needs dashboard)" and add the exact check to `.prodproof/MANUAL.md`.

9. **Write `.prodproof/audit-coverage.json`** from the auditors' reports:
   ```json
   { "surfaces": [
     { "surface": "database", "applicable": true,
       "tried": ["probe-rls anon read on 7 tables", "userB select/update/delete on userA rows in invoices, projects"],
       "findings": ["F-003"], "notVerified": ["point-in-time recovery (dashboard)"] },
     { "surface": "payments", "applicable": false, "reason": "no payments provider in stack.json" } ] }
   ```
   One entry per surface. `tried` must be non-empty for every applicable surface, including those with no findings.

## Done when

`findings.jsonl` is valid; no `candidate` remains; every `open` finding has an evidence file that exists; `audit-coverage.json` covers `auth`, `database`, `payments`, `deploy`, `platform` (and `performance` when run).

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" check audit
node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" done audit
```

## Rules that matter here

- Evidence over claims: no reproduction, no finding. Withdrawing a candidate is a good outcome, not a failure.
- Local or preview target only; Stripe test mode only. Probes refuse remote URLs unless `--allow-remote`, which is for a test project the user named - never production.
- This phase changes no app code. Fixes belong to the fix phase.
- Redact tokens, cookies and keys from every evidence file; name keys, never print values.
- Use `npm audit` / osv-scanner for advisories. Do not report vulnerabilities from memory.
- Honest severity: see the rubric in `references/finding-format.md`. Do not inflate to look thorough or deflate to look finished.
- Clean up what probes created: test clocks, Stripe test customers, inserted rows.
