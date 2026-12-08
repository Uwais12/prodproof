# Architecture — the contract every part of the plugin follows

`prodproof` is a Claude Code plugin. Skills hold the method, scripts do the mechanical work, hooks enforce it.
Everything the plugin writes into a target app lives in `.prodproof/` at that app's root.

## Layout

```
.claude-plugin/plugin.json, marketplace.json
skills/<name>/SKILL.md (+ references/)   # agentskills.io standard frontmatter only: name, description
agents/{auditor,verifier,reviewer}.md
hooks/hooks.json                         # → scripts/hooks/*.mjs
scripts/*.mjs                            # Node ≥ 20, zero dependencies, each has --help and --json
schemas/*.schema.json
templates/                               # READINESS.md, MANUAL.md, app-map.md, ci.yml, playwright/
fixtures/leaky-saas/                     # planted-bug sample app + PLANTED.md answer key
evals/<case>/prompt.md + graders/*.md    # claude plugin eval
tests/*.test.mjs                         # node --test
```

Inside skills and hooks, scripts are addressed as `node "${CLAUDE_PLUGIN_ROOT}/scripts/<name>.mjs"`.

## Skills (slash commands)

| Skill | Command | Phase |
|---|---|---|
| `run` | `/prodproof:run` | Orchestrator: runs the phases below in order, resumable |
| `setup` | `/prodproof:setup` | 0 Preflight & safety |
| `map` | `/prodproof:map` | 1 Understand |
| `test` | `/prodproof:test` | 2 Test |
| `audit` | `/prodproof:audit` | 3 Audit |
| `fix` | `/prodproof:fix` | 4 Fix |
| `grow` | `/prodproof:grow` | 5 SEO + market research |
| `report` | `/prodproof:report` | 6 Readiness receipt, CI, PR |
| `quick` | `/prodproof:quick` | 15-minute triage (no test generation) |

Phase ids used everywhere: `setup`, `map`, `test`, `audit`, `fix`, `grow`, `report`.

## Artifacts in the target app (`.prodproof/`)

| File | Written by | Format |
|---|---|---|
| `state.json` | `contract.mjs` | `{ "version":1, "phase": "<id>"|null, "done": ["setup",…], "paused": "<reason>"|null, "skipped": { "<phase>": "<reason>" }, "baseSha": "…", "startedAt": "ISO" }` |
| `stack.json` | `detect-stack.mjs` | see below |
| `target.json` | setup skill | `{ "baseUrl": "http://localhost:3000", "start": "npm run dev", "kind": "local"|"preview", "envFile": ".env.local", "productionHosts": ["acme.com"], "withheld": ["STRIPE_SECRET_KEY"] }` (`withheld` = unsafe env vars the app is run without) (the guard refuses writes, tests and probes against `productionHosts`) |
| `keys.json` | `verify-keys.mjs` | report, never contains secret values |
| `quick.json` | `quick.mjs` | results of the mechanical quick checks |
| `report.html` | `report.mjs` | the results page shown to the person (git-ignored) |
| `app-map.md` | map skill | from `templates/app-map.md` |
| `use-cases.json` | map skill | `schemas/use-cases.schema.json` |
| `state-machines.json` | map skill | `schemas/state-machines.schema.json` |
| `findings.jsonl` | `findings.mjs` | one JSON object per line, `schemas/finding.schema.json` |
| `evidence/<finding-id>/` | audit/fix | request/response dumps, screenshots, `red.txt`, `green.txt` |
| `seo-report.md`, `market.md` | grow skill | markdown, every claim sourced |
| `MANUAL.md` | fix/report | steps only the human can do |
| `READINESS.md` | report skill | from `templates/READINESS.md` |

`.prodproof/evidence/` and `keys.json` are git-ignored by setup; the rest is committed.

### use-cases.json

```json
{ "app": "acme", "cases": [
  { "id": "D2", "category": "security", "title": "User B cannot read User A's invoices",
    "actor": "signed-in user", "preconditions": ["two users exist", "user A has an invoice"],
    "steps": ["sign in as B", "request A's invoice by id"],
    "expect": { "ui": "404 or redirect", "data": "no rows returned; nothing written" },
    "tests": ["e2e/D2-invoice-isolation.spec.ts"] } ] }
```
`id` = one capital letter + number. Categories: `auth` (A), `core` (C), `security` (D), `payments` (P), `responsive` (R), `errors` (E), `seo` (S).
Test files carry the id in the test title: `test("D2 user B cannot read user A's invoices", …)`.

### state-machines.json

```json
{ "machines": [ { "name": "subscription", "entity": "profiles.plan",
  "states": ["none","active","past_due","canceled"],
  "transitions": [ { "from": "none", "to": "active", "on": "checkout.session.completed" } ],
  "illegal": [ { "from": "canceled", "to": "active", "why": "needs a new checkout" } ],
  "tests": ["tests/subscription.machine.test.ts"] } ] }
```

### finding (one line of findings.jsonl)

```json
{ "id": "F-001", "surface": "database", "severity": "critical", "title": "…",
  "location": "supabase/migrations/0007.sql:14", "scenario": "As user B, GET /rest/v1/invoices?user_id=eq.A returns 3 rows",
  "evidence": [".prodproof/evidence/F-001/anon-select.txt"], "fix": "…",
  "status": "open", "useCase": "D2", "class": "rls-permissive-policy" }
```
- `surface`: `auth` | `database` | `payments` | `deploy` | `platform` | `performance` | `seo`
- `severity`: `critical` | `important` | `minor` | `accepted-risk`
- `status`: `candidate` → (`open` | `withdrawn`) → `fixed` | `accepted` | `manual`
- A finding may only become `open` with ≥1 evidence path that exists; only `fixed` with `evidence/<id>/red.txt` and `green.txt`.

## Scripts (all: `--dir <app root>` default cwd, `--json`, exit 0 ok / 1 problems / 2 usage)

| Script | What it does |
|---|---|
| `detect-stack.mjs [--write]` | Detects framework, versions, db, auth, payments, host, package manager, test runners, CI. `deep[]` = parts with a dedicated reference and probe, `general[]` = parts audited with `skills/audit/references/any-stack.md`; `supported` is false only when there is no web framework at all. `--write` saves `.prodproof/stack.json`. |
| `verify-keys.mjs [--live] [--write] [--env <file>…]` | Finds env files, classifies every known key (Stripe, Supabase, Clerk, MongoDB, NextAuth, Vercel, OpenAI, Resend, Sentry, Upstash) **without printing values**. Blocks: live Stripe/Clerk keys, service-role/secret keys under `NEXT_PUBLIC_*`, secrets tracked by git. `--live` calls each provider read-only to confirm the key works and is test-mode. |
| `contract.mjs status|begin <phase>|check [phase]|done <phase>|pause "<reason>"|reset` | Phase state + contract checks (table below). `check` exits 1 and lists what is missing. `skip <phase> "<reason>"` records a phase that cannot run here and moves on. `pause` is for waiting on the person: it lets the session stop mid-phase; the next `check` or `begin` resumes. |
| `findings.mjs add|list|set|summary` | Append/validate/update findings. `add --surface … --severity … --title … --location … --scenario … [--fix …] [--use-case D2] [--class …] [--evidence path]` (or `add --from '<json>'`) always creates a `candidate`; `set <id> --status <s> [--evidence path] [--reason "…"]` refuses invalid transitions; `accepted`/`manual`/`withdrawn` need `--reason`. |
| `probe-rls.mjs [--url <supabase url>] [--anon <key>] [--tables a,b] [--jwt-b <B's access token> --owner-col user_id --a-id <A's id>] [--write-probes]` | Reads each table with only the anon key (rows back = public), and A's rows while signed in as B. `--write-probes` also tries an empty insert as anon and deletes the row again. An empty table is reported `inconclusive`: seed a foreign row first. Reads keys from env (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`) when flags absent; tables default to those found in `supabase/migrations`. Refuses non-local URLs unless `--allow-remote`. |
| `probe-webhook.mjs --url <local webhook url> [--secret whsec_…]` | Stripe webhook checks: sends harmless events of type `prodproof.probe`: unsigned → must 4xx; wrong signature → must 4xx; with `--secret`: stale timestamp → must 4xx, correctly signed → must 2xx. Duplicate and out-of-order delivery of real events is tested by the agent with `stripe trigger`, asserting database state. Local URLs only unless `--allow-remote`. |
| `probe-headers.mjs --url <url>` | Security headers, cookies flags, `robots`/`sitemap`, `x-powered-by`, source-map exposure. |
| `scan-bundle.mjs [--build-dir <dir>]` | Finds the client build (Next, Vite, Remix, Nuxt, SvelteKit, Astro) and greps it + public-prefixed env names for secret-shaped strings (never prints the value). |
| `quick.mjs [--url <url>] [--open] [--no-audit]` | The mechanical quick check in one command: stack, keys, bundle secrets, Supabase rules as written in the migrations, `npm audit`, and headers with `--url`. Writes `stack.json`, `keys.json`, `quick.json` (`{ checks: [{ area, status: pass|fail|warn|skip, name, detail, where }] }`) and the report. Exit 1 when it finds problems. |
| `report.mjs [--open]` | Renders `.prodproof/report.html` from every artifact so far (keys, quick checks, findings, audit coverage, use-case tests, verdict): problems, things to check, fixes, passes, and areas not checked. `--open` shows it in the browser (skipped when `CI` or `PRODPROOF_NO_OPEN` is set). |
| `hooks/guard.mjs` | PreToolUse(Bash): blocks destructive / production-touching commands. |
| `hooks/session-start.mjs` | SessionStart: prints current phase, unmet contract items, open findings. |
| `hooks/stop-contract.mjs` | Stop: while a phase is active and its contract is unmet, blocks the stop once with the missing items. |

## Phase contracts (checked by `contract.mjs check`)

| Phase | Done when |
|---|---|
| `setup` | `stack.json`, `target.json`, `keys.json` exist; every `block` key is either listed in `target.json` `withheld` or recorded as a finding; current git branch is not the default branch |
| `map` | `app-map.md` non-empty; `use-cases.json` valid with ≥ 5 cases incl. at least one each of auth/core/security; `state-machines.json` valid |
| `test` | every use case lists ≥ 1 test file that exists and contains its id; `.prodproof/test-results.json` exists with `{ "command": "...", "exitCode": 0|n, "failing": [ids…] }`; every failing id is referenced by a finding (`useCase`) |
| `audit` | `findings.jsonl` valid; no `candidate` left; every `open` finding has existing evidence; `.prodproof/audit-coverage.json` lists all applicable surfaces with `tried: [...]` |
| `fix` | no `critical`/`important` finding is `open` (must be `fixed`, `accepted`, `manual`); every `fixed` has red+green; `test-results.json` exitCode 0 |
| `grow` | `seo-report.md` and `market.md` exist and contain at least one `http` source link each |
| `report` | `READINESS.md` exists and contains a verdict line `Verdict: SHIP|FIX THEN SHIP|HOLD`; `MANUAL.md` exists |

## Hard rules for every skill

0. Just run: no questions during the run. Decide, note it in `.prodproof/DECISIONS.md`, continue; skip what cannot run and report it as not checked. Questions come once, at the end.
1. Evidence over claims — a finding without a reproduction is a `candidate`, not a finding.
2. Never touch production on your own: local or preview only, Stripe test mode only, never push to the default branch, never `vercel --prod`. The single exception is the ship step at the very end, and only after the person says yes to it in this conversation.
3. Never print, log or commit secret values. Refer to keys by name.
4. Never weaken an assertion to make a test pass. A red test is a test bug (fix the test) or an app bug (file a finding).
5. The fixer never grades itself: verification of findings and fixes goes to the `verifier` / `reviewer` agents.
6. Follow the target repo's own conventions (`AGENTS.md`, `CLAUDE.md`, linters, test runner, package manager).
7. Anything only the human can do (rotate a key, change a dashboard setting) goes to `.prodproof/MANUAL.md` with exact steps.
