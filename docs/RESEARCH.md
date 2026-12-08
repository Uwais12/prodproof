# Research — state of the art (2026-12-07)

This file is the evidence behind `REQUIREMENTS.md`.
Star counts pulled with `gh api` on 2026-12-07.

## 1. Who already does part of this

| Project | ★ | Overlap | What it lacks |
|---|---|---|---|
| [garrytan/gstack](https://github.com/garrytan/gstack) `/qa` + `/gstack-ship` | 143k | **Closest thing.** Browser QA of a URL, severity triage, regression test before fix, re-verify, evidence in `.gstack/qa-reports/`, Stop-hook "skill contracts", public evals vs baseline | Generic: no use-case inventory, no state-machine tests, no stack probes (RLS, Stripe lifecycle, Clerk), no SEO/market/launch. Part of a large dev-methodology pack |
| [anthropics/claude-plugins-official](https://github.com/anthropics/claude-plugins-official) `claude-security` | 49k (repo) | Map code → hunt → adversarially challenge findings → patch; GitHub Action | Security only, generic, static-first |
| [anthropics/claude-code-security-review](https://github.com/anthropics/claude-code-security-review) / `/security-review` | 7.3k | Diff security review | Diff only |
| [trailofbits/skills](https://github.com/trailofbits/skills) | 8.7k | Expert security skills | Not stack-specific, not QA |
| [raroque/vibe-security-skill](https://github.com/raroque/vibe-security-skill) | 1.3k | Supabase/Stripe/secrets checklist | Static checklist, no tests, no browser |
| Playwright Test Agents (`npx playwright init-agents --loop=claude`) | (Playwright 102k) | Planner → generator → healer, writes real specs | No app understanding, no auth/stack knowledge, no audit |
| [usestrix/strix](https://github.com/usestrix/strix), [KeygraphHQ/shannon](https://github.com/KeygraphHQ/shannon) | 79k / 53k | Agentic pentest with real PoC exploits | General pentest, not readiness/tests/SEO |
| ~20 "vibe audit" skills/plugins (prod-readiness 33★, vibe-shield 87★, Hypership vibe-check 15★, …) | <100 | Static checklists | Everything dynamic |
| Commercial AI QA: QA Wolf, Momentic, TestSprite, Bug0, Meticulous, Checksum | — | AI-generated E2E | $19–$8k/mo, cloud, lock-in. **Octomind shut down May 2026** taking users' tests with it |

**Gap:** nobody combines *understand the app → use-case inventory → state-machine & multi-user tests committed to the repo → live stack probes (RLS, IDOR, Stripe lifecycle, cache leaks) → fix with proof → SEO/market → launch assets*, stack-aware for Vercel + Supabase/Mongo + Clerk/NextAuth + Stripe. Demand evidence: Escape.tech scanned 5.6k vibe-coded apps → 2k+ vulns, 400+ secrets; CVE-2025-48757 (Lovable RLS) exposed 170+ apps.

**Risk:** gstack has the audience and is moving in this direction. Differentiate on stack depth + committed artifacts + published catch-rate evals; consider being compatible with gstack/superpowers rather than competing on dev loop.

## 2. Claude Code mechanics to build on (Dec 2026)

- **Skills** — agentskills.io standard (`name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools`). Claude-only keys (`context: fork`, `hooks`, `paths`, `disable-model-invocation`, `!` shell injection) break portability → keep portable skills to standard keys. Description+when_to_use capped at 1,536 chars in listing.
- **Plugins** — `.claude-plugin/plugin.json`; components: `skills/ agents/ hooks/hooks.json .mcp.json workflows/ monitors/ output-styles/`. `userConfig` with `sensitive: true` (keychain) for keys. `claude plugin validate --strict`. No top-level `bin/` (blocks claude.ai/Cowork install). Name must not start `claude-`.
- **Cross-agent** — superpowers pattern: one `skills/` tree + `.claude-plugin/`, `.codex-plugin/`, `.cursor-plugin/` manifests. `npx skills add` (vercel-labs/skills, 42.7k★) installs plain skills into 60+ agents.
- **Hooks** — 34 events. `Stop`/`SubagentStop` exit 2 blocks (cap 8 consecutive blocks). Types: command, http, prompt, agent. `SessionStart` matcher `compact` for re-injecting state.
- **Dynamic workflows** — JS `agent()/parallel()/pipeline()` with JSON-schema outputs, resumable, 16 concurrent agents; ship in plugin `workflows/`. Their own example: "audit every route… adversarially verify each finding".
- **Evals** — `claude plugin eval`: `evals/<case>/prompt.md` + graders (regex, file_exists, tool_used, llm, baseline), auto no-plugin baseline, sandboxed.
- **Bundled** — `/verify` (records a per-repo run recipe), `/run`, `/code-review`, `/goal`.
- **Headless** — `claude -p --permission-mode dontAsk --max-budget-usd`, `anthropics/claude-code-action`.

## 3. Browser layer

- Exploration: **`playwright-cli`** (15.7k★; Playwright MCP README now says coding agents should prefer the CLI) or **`agent-browser`** (55.8k★). Chrome DevTools MCP (61.7k★) for perf traces / console.
- Durable tests: plain **`@playwright/test`** — only option that needs no LLM in CI. Follow planner → generator → healer with `seed.spec.ts`.
- Auth: per-role `storageState` setup project. Clerk: `@clerk/testing/playwright` `clerk.signIn()` (dev keys). Supabase: `auth.admin.generateLink({type:'magiclink'})`, Mailpit on local. One spec does the real email/OTP path.

## 4. Practices that matter

- Anthropic, *Harness design for long-running apps* (2026-03-24): agents grade their own work too kindly → **separate skeptical evaluator** that clicks the live app and checks **DB state**; agree "done" contract before work; planner prevents under-scoping.
- Best-practices doc ladder: prompt < `/goal` < Stop hook < independent reviewer. "If you keep adding emphasis… it belongs in a hook."
- gstack: Stop-hook contracts made 42/66 sessions actually run reviewers; skills that don't beat baseline get deleted (`/cso` was cut).
- Reviewers told to find problems always find some → require concrete failure scenario + evidence, allow withdrawal.

## 5. Check library (stack-specific)

**Supabase** — `supabase db advisors` (splinter: 0013 rls_disabled, 0010 security_definer_view); advisors only check policies *exist* → probe anon / user A vs B CRUD on every table with seeded foreign rows; no service_role in client bundle; server actions using service-role client bypass RLS; storage bucket policies; email confirm, OTP expiry, custom SMTP; Realtime DELETE not RLS-filtered.
**Mongo Atlas** — `0.0.0.0/0` (report as accepted risk on Vercel w/o Static IPs + least-privilege user); module-scope client + `attachDatabasePool`; NoSQL operator injection (`$ne`, `$where`) → zod + strip `$`; sparse-unique-null E11000; 16MB docs; sort memory limits.
**Vercel** — previews pointing at prod DB / prod Stripe keys; env per environment; Deployment Protection (Hobby = previews only) and exceptions; cron `CRON_SECRET` fail-closed; `maxDuration`; BotID on signup/checkout/AI; security headers (CSP missing everywhere in user's apps); image-optimisation quota 402s; preview deployments indexed.
**Stripe** — raw-body signature verification; `event.id` idempotency; out-of-order events; price from server allowlist; grant on webhook not success_url; all subscription states (`incomplete`, `incomplete_expired`, `past_due`, `unpaid`, `canceled`) + `invoice.payment_failed`; test clocks + `stripe trigger` for lifecycle; daily reconcile; customer ↔ user binding (email-hijack of customer); portal cancel actually revokes.
**Auth / Next.js** — middleware-only auth (Clerk deprecated `createRouteMatcher` protection; server actions not protectable by middleware); every exported `"use server"` is a public endpoint → authn + authz (IDOR) + zod; open redirects (`//`, `/\`, `%5C`); unverified-email account takeover; credentials die with account; rate limiting; cross-user cache leaks (log in as A then B, diff); `NEXT_PUBLIC_` leaks (scan `.next/static`); advisories via `npm audit`/osv-scanner, not hardcoded CVEs (React2Shell CVE-2025-55182, CVE-2025-29927).
**Ops / legal** — Sentry with hidden source maps; health endpoint; lazy client init (build must not need secrets); env validation at boot; backups + restore drill; privacy/terms/cookie consent (PECR/GDPR) as drafts flagged "not legal advice".
**Test quality** — fast-check `fc.commands` model-based tests for inferred state machines; Stryker mutation score on auth/billing/webhooks only; axe-core per journey page; MSW / `page.route()` failure injection.
**SEO** — per-route metadata, canonical, OG 1200×630, sitemap/robots, JSON-LD, noindex private routes, CWV (LCP ≤2.5s, INP ≤200ms, CLS ≤0.1) via Lighthouse CI; llms.txt is low value (optional). Market: web search + competitor pricing/feature pages + Reddit/HN complaints → gap matrix; DataForSEO MCP as optional BYO-key.
**Launch** — HyperFrames (97k★) > Remotion (licence check for OSS); reuse E2E journey specs as the demo script so videos regenerate.

## 6. Patterns taken from earlier production-readiness work

Practices that worked when doing this by hand, and that the plugin now encodes: a Stop hook that refuses to end while tests are red; a recorded session-start commit to diff against; a quote-stripping guard for destructive shell commands, with its own tests; a read-only reviewer that must give file:line, a concrete failure scenario and the fix; review in two passes (spec, then quality); an edge-case enumeration list; "fix bugs as a class"; repo invariants written as tests; UI checks across viewports and colour schemes; verifying the deployed commit rather than trusting CI; running candidate builds with placeholder secrets; a use-case table whose ids become test names; an RLS probe that seeds rows owned by another user; Stripe attack tests that assert test-mode keys first.

Failure classes seen repeatedly in real AI-built apps (these became the fixture's planted bugs): a forgeable admin cookie; IDOR through an unscoped lookup; open redirects including `/\`; rate limits keyed on a client-supplied header; tenant spoofing through a request header; secret columns readable through RLS; RLS helper functions executable by anon; a Stripe customer attached by a typed email; env vars read at module load and empty at runtime; auth URLs left on an old domain; a webhook secret committed in docs; sparse unique indexes on null; SDK clients built at module scope breaking the build; image-optimisation quotas returning 402; middleware calling the auth provider on static assets; serverless timeouts; `past_due` subscriptions still treated as paid; no `invoice.payment_failed` handling.
