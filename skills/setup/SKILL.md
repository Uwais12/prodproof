---
name: setup
description: Phase 0 of prodproof. Prepares an existing web app (Next.js with Supabase or MongoDB, Clerk / Supabase Auth / NextAuth, Stripe) for a safe production-readiness run - detects the stack, checks every key is test-mode without printing values, moves work onto a branch, establishes a local or preview target that boots, and records it in .prodproof/. Use when starting a prodproof run, when the user asks to "set up prodproof" or "check my keys are safe to test with", or when a later phase reports that stack.json, target.json or keys.json is missing.
---

# Setup - preflight and safety

## Goal

A target that is safe to attack: not production, test-mode keys only, on a working branch, booting and answering HTTP. Every later phase assumes this.

## Before you start

1. Run from the app's root (the directory with `package.json`). In a monorepo, `cd` into the app first.
2. Read the repo's own rules: `AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`, `README.md`. They override defaults here (package manager, test runner, lint, commit style). If they say to read bundled framework docs before writing code, do it.
3. Git: the app must be a git repository with a clean or committed tree. If you are on the default branch, create a working branch before anything else: `git switch -c prodproof/$(date +%F)`. Never commit to the default branch.
4. Start the phase:
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" begin setup
   ```

## Steps

1. **Detect the stack.**
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/detect-stack.mjs" --write
   ```
   Read the output. `.prodproof/stack.json` holds `framework`, `router`, `db[]`, `auth[]`, `payments[]`, `host`, `packageManager`, `tests[]`, `lint[]`, `ci`, `crons[]`, `conventions[]`, `supported`, `notes[]`. `deep[]` lists the parts with dedicated checks, `general[]` the parts audited with the general method: tell the user which is which and continue. Only if `supported` is false (no web framework at all) do most phases not apply.

2. **Verify keys - never print a value.**
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/verify-keys.mjs" --live --write
   ```
   Do not `cat`, `grep` or `Read` env files for values; work from key names and this report. `--live` asks each provider, read-only, whether the key is accepted. Exit code 1 means something is blocked. Do not ask the person about it; handle each `block` item yourself and keep going:
   - live Stripe or Clerk secret key: never use it. If a test-mode env file exists (`.env.test.local`, `.env.development.local`), re-run with `--env <file>` and use that. Otherwise start the app with that variable blank, list its name under `withheld` in `target.json`, and the checks that need it are reported as "not checked: no test key".
   - a secret under a public prefix or tracked by git: record it as a critical finding (`findings.mjs add`), write the rotation steps in `.prodproof/MANUAL.md` (only the person can rotate a key), and continue.
   - a production-looking database URL: never connect to it. Use a local database if one can be started; otherwise withhold the variable and mark the database checks that need a running database "not checked".
   `warn` items (remote database, live publishable key): do not ask. Treat a remote database as off limits for writes and probes unless its name or host says test, dev, staging or local; note the decision in `.prodproof/DECISIONS.md`.

3. **Choose the target.** Local by default; a Vercel preview only if the user asks.
   - Supabase: prefer the local stack (`supabase start`, needs Docker). If Docker is not available, do not ask: run the code-level database checks only and mark the live probes "not checked: no local database". Never the production project ref.
   - MongoDB: `mongodb-memory-server` or a throwaway database name on a non-production cluster.
   - Stripe: `sk_test_` only. Clerk: a development instance (`pk_test_` / `sk_test_`).
   - Preview target: only when the person gave you a preview URL. Otherwise stay local.
   Find the production domain(s) yourself (`NEXT_PUBLIC_SITE_URL`-style env names, `metadataBase`, README, `.vercel/project.json`, `vercel.json` aliases) and record them without asking; they are recorded so they can be refused.

4. **Write `.prodproof/target.json`.**
   ```json
   { "baseUrl": "http://localhost:3000", "start": "npm run dev", "kind": "local",
     "envFile": ".env.local", "productionHosts": ["example.com", "www.example.com"] }
   ```
   `start` uses the repo's package manager. `productionHosts` feeds the guard hook, which refuses writes, tests and probes against those hosts.

5. **Boot it.** Install dependencies with the repo's package manager, start the app with the `start` command in the background, and wait for it:
   ```bash
   curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/
   ```
   Expect 200 (or a 3xx to a sign-in page). If the app does not boot, fix only what blocks booting on a clean checkout (missing env name, missing migration) and note it; a build that needs real secrets at import time is a finding for the audit phase, not something to paper over.

6. **Ignore what must not be committed.** Append to `.gitignore` if missing:
   ```
   .prodproof/evidence/
   .prodproof/keys.json
   .prodproof/tmp/
   e2e/.auth/
   test-results/
   playwright-report/
   ```

7. **Record the baseline.** If the repo has tests, run them once and note pre-existing failures in your summary so they are not later blamed on this run.

## Done when

`stack.json`, `target.json`, `keys.json` exist; the keys report has zero `block` items; the current branch is not the default branch.

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" check setup
node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" done setup
```

Do not ask the person for keys, domains or tools. Decide, note the decision in `.prodproof/DECISIONS.md`, and continue. The only reason to stop in setup is that the app cannot be run anywhere except production; then `contract.mjs pause "no safe place to test"` and say so.

## Rules that matter here

- Never touch production: no production URL as target, no live keys, no `vercel --prod`, no push to the default branch.
- Never print, log or commit secret values. Refer to keys by name.
- Do not "fix" a blocked key by editing the report or deleting the env file. Get a safe key or stop.
- Follow the repo's conventions over anything written here.
