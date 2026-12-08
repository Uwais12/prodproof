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
   Do not `cat`, `grep` or `Read` env files for values; work from key names and this report. `--live` asks each provider, read-only, whether the key is accepted. Exit code 1 means something is blocked. Any `block` item stops the run:
   - live Stripe or Clerk secret key in a local env file: ask the user for test-mode keys in a separate env file (e.g. `.env.test.local`) and re-run with `--env <file>`;
   - a secret under `NEXT_PUBLIC_*` or tracked by git: this is already a critical finding. Record the rotation steps in `.prodproof/MANUAL.md` (the key must be rotated by the human; removing it from the code is not enough) and ask the user how to proceed.
   `warn` items (remote database, live publishable key) need an explicit answer from the user before you continue.

3. **Choose the target.** Local by default; a Vercel preview only if the user asks.
   - Supabase: prefer the local stack (`supabase start`, needs Docker). If unavailable, a dedicated non-production project the user names. Never the production project ref.
   - MongoDB: `mongodb-memory-server` or a throwaway database name on a non-production cluster.
   - Stripe: `sk_test_` only. Clerk: a development instance (`pk_test_` / `sk_test_`).
   - Preview target: needs the preview URL and, if Deployment Protection is on, a bypass token supplied by the user. Confirm the preview's env does not point at the production database before using it.
   Find the production domain(s) (`NEXT_PUBLIC_SITE_URL`-style env names, `metadataBase`, README, `.vercel/project.json`) and confirm them with the user; they are recorded so they can be refused.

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

Whenever you need the user (keys, production domain, Docker), run `node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" pause "<what you need>"` first and then ask; without the pause the stop hook sends the session back to work. The next `check` or `begin` resumes.

## Rules that matter here

- Never touch production: no production URL as target, no live keys, no `vercel --prod`, no push to the default branch.
- Never print, log or commit secret values. Refer to keys by name.
- Do not "fix" a blocked key by editing the report or deleting the env file. Get a safe key or stop.
- Follow the repo's conventions over anything written here.
