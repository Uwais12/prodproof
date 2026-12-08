---
name: quick
description: 15-minute production-readiness triage of an existing web app (Next.js with Supabase or MongoDB, Clerk / Supabase Auth / NextAuth, Stripe). Detects the stack, checks keys without printing them, scans the client bundle for secrets, probes security headers and Supabase row-level security, runs npm audit and reads the ten riskiest places in the code, then prints a short table. Generates no tests and changes no app code. Use when the user wants a fast health check, asks "is this safe to launch?", or wants to see what a full prodproof run would find before committing to it. Also use for "quick prodproof check".
---

# Quick - 15-minute triage

## Goal

A short, honest table of the most likely launch blockers, in about fifteen minutes. This is triage: it does not write tests, fix anything, or change phase state. The only file written is `.prodproof/quick-report.md`.

## Before you start

Run from the app's root. Do not run `contract.mjs begin`; this skill is outside the phase pipeline. Read `AGENTS.md` / `CLAUDE.md` if present. Never read env file values; use key names and the script reports.

## Steps

0. **Run the mechanical checks in one command and keep its results.**
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/quick.mjs" [--url <local or preview URL if the app is running>]
   ```
   It runs steps 1-3 and 6 below (and 4 when you pass `--url`), reads the Supabase migrations for tables without row-level security, and writes `.prodproof/quick.json`, `stack.json`, `keys.json` and `.prodproof/report.html`. Use its output for those steps instead of re-running each script; do the remaining steps yourself.

Run the mechanical checks first (1-6 are independent; run them in parallel where you can).

1. **Stack.**
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/detect-stack.mjs" --json
   ```
2. **Keys.**
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/verify-keys.mjs" --json
   ```
   Any `block` item (live key in a local env file, secret under `NEXT_PUBLIC_*`, secret tracked by git) goes to the top of the table.
3. **Client bundle.** Build if there is no `.next` directory and the build is quick; otherwise scan what exists and say so.
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/scan-bundle.mjs" --json
   ```
4. **Headers.** Against a local or preview URL if one is running; a production URL is acceptable here only because this probe sends GET requests and nothing else.
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/probe-headers.mjs" --url <url> --json
   ```
5. **Row-level security** (only if `db` includes `supabase`, and only against a local stack or a test project the user names with `--allow-remote`; never production).
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/probe-rls.mjs" --json
   ```
   Empty tables come back `inconclusive`; report them as "not proven", never "pass".
6. **Dependencies.**
   ```bash
   npm audit --json
   ```
   Use the repo's package manager equivalent (`pnpm audit`, `yarn npm audit`). Report counts by severity and the top advisories that have a fix available. Do not rely on a remembered list of CVEs.

7. **Top-10 static reads.** Open the code, not just grep hits, for each that applies:
   1. Stripe webhook route: raw body + signature verification before any use of the event.
   2. Every file with `"use server"`: each exported action checks the user and scopes by owner.
   3. Route handlers under `app/api/**/route.ts`: same check; note any protected only by middleware.
   4. Middleware / proxy: what it matches, and whether anything relies on it alone.
   5. Supabase: tables without `enable row level security`; policies with `using (true)`; service-role client used in user-facing code.
   6. MongoDB: queries built from request bodies without validation; queries not scoped by user id.
   7. Checkout creation: price or amount taken from the client.
   8. Entitlement: where "is paid" is decided, and whether `past_due` / `canceled` lose access.
   9. Redirects that use a `next` / `redirect` / `returnTo` parameter without validation.
   10. Cron routes and admin routes: secret or role check that fails closed.

8. **Record what the static reads found, then show the person the results page.** For each problem from step 7 (and step 5), add it so it appears in the report:
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/findings.mjs" add --surface <auth|database|payments|deploy|platform|seo> --severity <critical|important|minor> --title "…" --location "file:line" --scenario "…" --fix "…"
   ```
   (They are recorded as candidates: suspected, not yet reproduced. The quick check does not reproduce anything.) Then:
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/report.mjs" --open
   ```
   This opens `.prodproof/report.html` in the person's browser (every problem, everything to check, everything that passed, what was not checked; it also has a "Copy fix prompt" button) and prints a summary.

   **Then, in your reply:** show that summary as it is (verdict line, counts, the numbered problems, what was not checked), give the report's path, and end with exactly this question: **"Do you want me to apply the suggested fixes?"** (No `contract.mjs pause` is needed: the quick check has no active phase.)

   **If they say yes:** switch from triage to fixing. Run the `setup` skill (branch, keys, safe target), then for each problem, most serious first: reproduce it and save the evidence (`findings.mjs set <id> --status open --evidence …`), then follow the `fix` skill (failing test, root-cause fix, passing test, reviewer). When done, run `report.mjs --open` again and go to the ship question in the `report` skill.

9. **Write `.prodproof/quick-report.md` and print the same table.**
   ```markdown
   # Quick triage - <app> - <date>
   Target probed: <url or "static only">

   | # | Area | Result | What was seen | Where |
   |---|------|--------|---------------|-------|
   | 1 | Keys | blocker / risk / ok / not checked | one line | file:line or key name |

   ## Not checked
   <what a full run adds: tests per use case, A-vs-B probes, Stripe lifecycle, fixes with evidence>
   ```
   Results are `blocker`, `risk`, `ok`, `not checked`. At most 15 rows, worst first.

## Done when

The table is printed and saved. Finish by stating plainly that static reads are suspicions until reproduced, and that `/prodproof:run` runs the full pipeline with proof.

## Rules that matter here

- Write nothing outside `.prodproof/` (the quick report, the results page and the candidate findings live there). No test files, no fixes, no changes to the app.
- Never print a secret value; name the key.
- No write requests to any deployed URL. Probes that write (`probe-rls.mjs --write-probes`, `probe-webhook.mjs`) are local only and are not part of quick.
- Say "not checked" when you did not check. Do not turn an unread area into "ok".
