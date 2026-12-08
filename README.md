# prodproof

**Ship with proof.** An open-source Claude Code plugin that takes the app you built fast and gets it ready for real users.

It works on your machine. prodproof finds out whether it works for strangers: it reads your whole app, writes and runs the tests, attacks your auth, database and payments the way an outsider would, fixes what breaks, and leaves you a readiness report where every line links to evidence.

Built for the stack most new apps ship on: **Next.js on Vercel, Supabase or MongoDB, Clerk / Supabase Auth / NextAuth, and Stripe.**

> Status: early (v0.1). The scripts, hooks and contracts are tested; the skills have not yet been measured against the eval suite. See [Proof](#proof).

## What you get

| | |
|---|---|
| **A map of your app** | Every route, server action, table, webhook and cron, plus a numbered list of use cases and the state machines hiding in your code (subscriptions, sessions, onboarding). |
| **Tests you keep** | Plain Playwright and unit tests committed to your repo, one per use case, including "user B cannot see user A's data" and every subscription state. No AI needed to re-run them. |
| **Findings that are real** | Each issue is reproduced before it is reported: the request, the response, the rows that leaked. A second agent tries to disprove every one. |
| **Fixes with receipts** | For each fix: the failing test before, the passing test after, and an independent review. |
| **A readiness report** | `READINESS.md` with a verdict (SHIP, FIX THEN SHIP or HOLD), a table per area, and the short list of things only you can do. |

## Install

In Claude Code:

```
/plugin marketplace add Uwais12/prodproof
/plugin install prodproof@prodproof
```

Needs Node 20 or newer. No other dependencies.

## Use

Open Claude Code in your app's folder.

```
/prodproof:quick       15-minute check: the blockers, nothing written to your code
/prodproof:run   the full run, phase by phase
```

The full run stops twice to ask you: once to confirm the list of use cases, once before it starts fixing. You can also run a single phase:

| Command | Phase | Finishes when |
|---|---|---|
| `/prodproof:setup` | Detect the stack, verify your keys are test keys, pick a safe target, create a branch | no blocked keys, not on your default branch |
| `/prodproof:map` | App map, use cases, state machines | every case says what the UI and the database should look like |
| `/prodproof:test` | Write and run the tests | every use case has a test; every red test is explained |
| `/prodproof:audit` | Probe auth, database, payments, deploy, platform | every finding has evidence; every area lists what was tried |
| `/prodproof:fix` | Fix one finding at a time | red and green evidence for each; full suite passes |
| `/prodproof:grow` | SEO fixes and market research | every claim has a source |
| `/prodproof:report` | Readiness report, CI workflow, pull request | verdict written |

A phase cannot be marked done until its checklist is met. That is enforced by a script, not by asking nicely.

## Safe by default

prodproof is meant to be pointed at an app with real keys nearby, so it is careful:

- **Keys are verified first.** `verify-keys` reads your env files and refuses to start on a live Stripe key, a production Clerk key, a secret under `NEXT_PUBLIC_`, or a secret committed to git. With `--live` it asks each provider whether the key is valid. It never prints a key.
- **Local or preview only.** Probes refuse non-local URLs unless you pass `--allow-remote`. Tell it your production domain and it refuses to send writes or run tests against it.
- **A guard on the shell.** During a run, a hook blocks `git push --force`, pushes to `main`, `git reset --hard`, `vercel --prod`, remote database resets, dropping tables, Stripe live mode, and `rm -rf` on your project.
- **Nothing reaches `main`.** Work happens on a branch and ends in a pull request for you to review.
- **You stay in charge of the dashboards.** Rotating a key or changing a Vercel setting is written into `MANUAL.md` with exact steps, never done for you.

## The scripts work on their own

Each one is a single Node file with `--help` and `--json`. No Claude required.

```bash
node scripts/detect-stack.mjs                 # what is this app built on?
node scripts/verify-keys.mjs --live           # are these test keys, and do they work?
node scripts/scan-bundle.mjs                  # did a secret reach the browser?
node scripts/probe-rls.mjs                    # can a stranger read my Supabase tables?
node scripts/probe-webhook.mjs --url http://localhost:3000/api/stripe/webhook
node scripts/probe-headers.mjs --url http://localhost:3000
```

## Proof

- `npm test` runs the test suite for the scripts and hooks.
- `fixtures/leaky-saas` is a small, deliberately broken app with 14 planted bugs and an answer key (`PLANTED.md`).
- `evals/` holds cases for `claude plugin eval`, which also runs each case without the plugin so the difference is measurable.

Eval results have not been published yet. Until they are, treat the skills as untested advice and read what they change.

## What it is not

- Not a penetration test, a compliance audit or legal advice. Legal pages it drafts are drafts.
- Not for production: it tests a local or preview copy.
- Not a replacement for reading the pull request it opens.

## How it is built

[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) is the contract between skills, scripts and hooks. [`docs/REQUIREMENTS.md`](docs/REQUIREMENTS.md) is what it should do and why. [`docs/RESEARCH.md`](docs/RESEARCH.md) is the evidence behind the checks. [`site/index.html`](site/index.html) is the project page (one file, ready for GitHub Pages).

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md). Found a way to make it miss a bug? That is the most useful issue you can open.

## License

MIT
