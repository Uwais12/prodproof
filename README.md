<h1 align="center">prodproof</h1>
<p align="center"><b>Prove your app is ready for real users.</b><br>
A Claude Code plugin that reads your whole app, writes the tests, attacks it the way a stranger would,<br>fixes what breaks, and leaves a readiness report where every line has evidence behind it.</p>
<p align="center">
<a href="https://github.com/Uwais12/prodproof/actions/workflows/ci.yml"><img src="https://github.com/Uwais12/prodproof/actions/workflows/ci.yml/badge.svg" alt="ci"></a>
<img src="https://img.shields.io/badge/license-MIT-0b8a5e" alt="MIT">
<img src="https://img.shields.io/badge/dependencies-0-0b8a5e" alt="zero dependencies">
</p>

Works on **any JavaScript or TypeScript web app**: Next.js, Remix, SvelteKit, Nuxt, Astro, Vite, or a Node API.

| | Deep checks (dedicated probes and playbooks) | General checks (same method, provider-neutral playbook) |
|---|---|---|
| Framework | Next.js | Remix, SvelteKit, Nuxt, Astro, Vite, Express, Hono, Fastify |
| Database | Supabase, MongoDB | Firebase (playbook, no probe yet), Postgres, MySQL, SQLite, Convex, DynamoDB |
| Auth | Clerk, Supabase Auth, NextAuth | Auth0, Better Auth, Firebase Auth, Kinde, WorkOS |
| Payments | Stripe | Lemon Squeezy, Paddle, Polar, Razorpay, PayPal |
| Host | Vercel | Netlify, Cloudflare, Railway, Render, Fly |

It tells you at the start which parts of your stack get which. Not a JS/TS app? The key, header and webhook scripts still work on their own.

## Use it

**The easy way: tell your coding agent.** Open it in your app's folder and paste:

```
Use github.com/Uwais12/prodproof on this app. Follow its RUN.md. Start with the quick check.
```

It fetches prodproof and runs it. That works in Claude Code, Codex, Cursor or any agent that can run commands; [`RUN.md`](RUN.md) is the page it follows.

**Or install it as a Claude Code plugin** (recommended in Claude Code, because the safety guard and phase checks are then enforced automatically):

```
/plugin marketplace add Uwais12/prodproof
/plugin install prodproof@prodproof
```

Then just say **"prodproof my app"**, or use the commands:

```
/prodproof:quick     15-minute check. Changes nothing.
/prodproof:run       The full run, phase by phase.
```

Needs Node 20+. Nothing else.

## How it works

![The seven phases](docs/img/phases.svg)

## It just runs

No questions along the way. It makes the sensible choice, writes it in `.prodproof/DECISIONS.md`, and keeps going. If something is missing (Docker, a test key), it checks what it can and marks the rest "not checked". You get one summary at the end, then two questions: apply the remaining fixes, and ship.

## What you see

Both the quick check and the full run finish by opening a results page in your browser and printing the same summary in your terminal: every problem, everything worth checking, every fix, everything that passed, and anything that was not checked. The page has a **Copy fix prompt** button, and the agent asks: *"Do you want me to apply the suggested fixes?"* Once everything is fixed and proven it asks whether to ship; it merges to production only if you say yes.

<img src="docs/img/report.png" alt="The results page after a quick check on the sample app" width="720">

<sub>Real output: the quick check on the bundled sample app. Try it yourself without Claude: <code>node scripts/quick.mjs --open</code> in your app's folder.</sub>

## What you get at the end

<table><tr>
<td width="46%"><img src="docs/img/readiness.png" alt="Example readiness report"></td>
<td>

**A readiness report** with a verdict: `SHIP`, `FIX THEN SHIP` or `HOLD`.<br>Full example: [`examples/READINESS.md`](examples/READINESS.md)

**Tests you keep.** Plain Playwright and unit tests in your repo, one per use case. They run in CI with no AI.

**Fixes with receipts.** The failing test before, the passing test after, and an independent review.

**A short list for you.** Anything only you can do, like rotating a key, with exact steps.

<sub>The image is an illustrative example, not a recorded run.</sub>

</td></tr></table>

## Why you can trust a finding

![How a suspicion becomes a proven fix](docs/img/finding.svg)

## What it checks

| Area | It tries to… |
|---|---|
| **Auth** | call every route and server action as nobody, and as the wrong user; redirect you off-site; forge a session |
| **Database** | read and write your tables with only the public key; read user A's rows as user B; find secrets the browser can see |
| **Payments** | forge, replay and reorder Stripe webhooks; set its own price; walk every subscription state on a test clock |
| **Deploy** | find live keys, secrets in git, previews pointed at production, crons anyone can call |
| **Platform** | find missing security headers, vulnerable dependencies, cross-user cache leaks, missing error pages |
| **SEO** | find missing metadata, sitemap and robots problems, private pages being indexed |

It probes a local or preview copy. A suspicion only counts once it has been reproduced.

## Safe by default

- **Keys are checked first.** It refuses to start on a live Stripe key, a production Clerk key, a secret under `NEXT_PUBLIC_`, or a secret committed to git. It never prints a key.
- **Never production.** Probes refuse non-local URLs unless you allow a preview. Name your production domain and it refuses to touch it.
- **A guard on the shell.** During a run it blocks force-pushes, pushes to `main`, `git reset --hard`, `vercel --prod`, remote database resets, dropping tables and Stripe live mode.
- **Ends in a pull request.** Nothing reaches `main` or production unless you say yes when it asks.

What the key check looks like on the bundled sample app:

```
$ node scripts/verify-keys.mjs
ok     NEXT_PUBLIC_SUPABASE_ANON_KEY          .env.local:4
       Supabase anon key (public by design; RLS must do the protecting)
BLOCK  NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY  .env.local:5
       Supabase service-role key. It is under a public prefix, so it is shipped
       to every browser. Rename it, rotate it, and use it only on the server.
ok     STRIPE_SECRET_KEY                      .env.local:6
       Stripe test-mode secret key  [sk_test_…(38 chars)]

NOT safe to test: 1 blocked. Fix the BLOCK items first.
```

## How it is built

![Skills, scripts and hooks](docs/img/architecture.svg)

<details>
<summary><b>Commands</b></summary>

| Command | Does | Finishes when |
|---|---|---|
| `/prodproof:run` | All seven phases, resumable | the report is written |
| `/prodproof:quick` | 15-minute triage | a short table of blockers |
| `/prodproof:setup` | Stack, keys, safe target, branch | no blocked keys, not on your default branch |
| `/prodproof:map` | App map, use cases, state machines | every case says what the UI and database should show |
| `/prodproof:test` | Writes and runs the tests | every case has a test; every red test is explained |
| `/prodproof:audit` | Probes each area, verifies each finding | every finding has evidence on disk |
| `/prodproof:fix` | One finding at a time | red and green proof for each; suite passes |
| `/prodproof:grow` | SEO fixes, market research | every claim has a source |
| `/prodproof:report` | Report, CI workflow, pull request | verdict written |

</details>

<details>
<summary><b>Scripts you can run without Claude</b></summary>

Single Node files with `--help` and `--json`.

```bash
node scripts/quick.mjs --open                 # every no-setup check, then the results page
node scripts/detect-stack.mjs                 # what is this app built on?
node scripts/verify-keys.mjs --live           # are these test keys, and do they work?
node scripts/scan-bundle.mjs                  # did a secret reach the browser?
node scripts/probe-rls.mjs                    # can a stranger read my Supabase tables?
node scripts/probe-webhook.mjs --url http://localhost:3000/api/stripe/webhook
node scripts/probe-headers.mjs --url http://localhost:3000
```

</details>

<details>
<summary><b>For coding agents</b></summary>

- Working **on** this repo: read [`AGENTS.md`](AGENTS.md), then [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). Checks: `npm test`, `npm run check`, `npm run validate`.
- Working **with** it in an app: follow [`RUN.md`](RUN.md), or run `/prodproof:quick` / `/prodproof:run` if the plugin is installed. State lives in `.prodproof/`; `contract.mjs status` says what the current phase still needs, so a new session can pick up where the last one stopped.
- Every script has `--json` output and meaningful exit codes (0 clean, 1 problems, 2 usage).

</details>

## Where it stands

Version 0.1. The scripts, hooks and phase checklists are tested (`npm test`). The skills have **not** been measured yet: `evals/` has five cases over a sample app with 14 planted bugs ([answer key](fixtures/leaky-saas/PLANTED.md)), and results will be published here when they have been run. Until then, read what it changes.

It is not a penetration test, a compliance audit or legal advice.

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md). Found a way to make it miss a bug? That is the most useful issue you can open. Security reports: [`SECURITY.md`](SECURITY.md).

MIT · [Project page](site/index.html) · [Architecture](docs/ARCHITECTURE.md) · [Requirements](docs/REQUIREMENTS.md) · [Research](docs/RESEARCH.md)
