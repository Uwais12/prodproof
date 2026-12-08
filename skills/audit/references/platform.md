# App platform audit

Read this for the `platform` surface on every app: dependency advisories, observability, health, backups, rate limiting, legal pages. Error boundaries and cache leaks are in `nextjs.md`. Most items here end as code plus a `MANUAL:` step; record both.

## 1. Dependency advisories

**Why:** Framework and library advisories (auth bypass, RCE in server components, SSRF in image handling) are fixed by upgrading. The list changes weekly, so query it; do not rely on remembered CVE ids.
**Probe:** Use the package manager from `.prodproof/stack.json`:
```bash
npm audit --json > .prodproof/evidence/npm-audit.json; npm audit --omit=dev
pnpm audit --prod        # or: yarn npm audit --environment production
osv-scanner scan --lockfile=package-lock.json      # if installed; flags vary by version, see osv-scanner --help
npm outdated next react react-dom
```
For each high/critical advisory in a production dependency: is the vulnerable code path used (framework advisories: assume yes), and is a patched version available? Check the framework's own security advisories page for the installed major version.
**Fix:** Upgrade to the patched version in a separate commit and re-run the full test suite. Do not run `npm audit fix --force`. One finding per advisory that matters, severity by exploitability in this app; dev-only advisories are `minor` or not filed.
**Class:** `vulnerable-dependency`

## 2. Lockfile and install hygiene

**Why:** No lockfile or two lockfiles means production installs differ from what was tested.
**Probe:** `ls package-lock.json pnpm-lock.yaml yarn.lock bun.lock* 2>/dev/null`; `git ls-files | grep -E "lock"`. `npm ci` must succeed on a clean checkout. Check `engines.node` matches the host's Node version.
**Class:** `lockfile-missing` (minor)

## 3. Error reporting

**Why:** Without it you learn about failures from users, or never.
**Probe:** Look for an error reporter (Sentry or similar) in `package.json`, `instrumentation.ts` (with `onRequestError`), `app/global-error.tsx`, and client init. Throw a test error on the target through a dev-only route or by forcing a failing request and confirm an event is captured (ask the human to confirm in the dashboard, or check the SDK's debug output). Check server actions, route handlers and cron jobs are covered, not only the browser. Check events do not contain secrets or full request bodies with personal data.
**Fix:** Install the reporter per its Next.js guide (check the provider docs); DSN is not secret, the auth token for source-map upload is. `MANUAL:` create the project and alert rule.
**Class:** `no-error-reporting` (important)

## 4. Source maps are hidden

**Why:** Public `.map` files expose source; no maps at all makes stack traces unreadable.
**Probe:** `node "${CLAUDE_PLUGIN_ROOT}/scripts/probe-headers.mjs" --url "$BASE_URL" --json` reports source-map exposure. Confirm by hand: take a chunk URL from the page source and request `<chunk>.js.map`: expect 404.
**Fix:** `productionBrowserSourceMaps: false`; upload maps to the error reporter at build and delete them from the output (Sentry: the "hidden source maps" / delete-after-upload options; check the provider docs).
**Class:** `source-maps-public`

## 5. Logging

**Why:** Logs with tokens, passwords, full webhook bodies or personal data are a breach waiting in a log drain; no logs at all on payment and auth paths make incidents unanswerable.
**Probe:** `grep -rnE "console\.(log|error|info)\(" --include='*.ts' --include='*.tsx' --exclude-dir=node_modules app src lib | grep -iE "token|secret|password|key|session|body|headers|req\b"`. Exercise sign-in and a webhook on the target and read the server output for secrets. Check webhook and cron handlers log event id and outcome.
**Fix:** Log ids and outcomes, never credentials or raw bodies.
**Class:** `secrets-in-logs` (important) / `no-audit-log-on-critical-path` (minor)

## 6. Health endpoint and uptime check

**Why:** A cheap endpoint that proves the app and its database are reachable enables uptime monitoring and deploy verification.
**Probe:** `curl -s -i "$BASE_URL/api/health"` (try `/healthz`, `/api/healthz`). It should return 200 quickly, check the database with a trivial query, expose the commit sha if available, and leak nothing else (no env dump, no versions of everything).
**Fix:**
```ts
export const dynamic = "force-dynamic";
export async function GET() {
  try { await pingDb(); } catch { return Response.json({ ok: false }, { status: 503 }); }
  return Response.json({ ok: true, sha: process.env.VERCEL_GIT_COMMIT_SHA ?? null });
}
```
`MANUAL:` point an uptime monitor at it.
**Class:** `no-health-endpoint` (minor)

## 7. Backups and a restore drill

**Why:** A backup that has never been restored is a hope, not a backup. Free tiers often have no automated backups or short retention.
**Probe:** Determine what the current plan provides (Supabase daily backups / point-in-time recovery, Atlas cloud backup; both plan-dependent, check the provider docs) by asking the human. Then run a drill against the local or throwaway database only:
```bash
# Postgres / Supabase (local stack)
supabase db dump -f .prodproof/tmp/schema.sql && supabase db dump --data-only -f .prodproof/tmp/data.sql
# restore both files into a scratch database with psql and compare row counts per table
# MongoDB (local or throwaway)
mongodump --uri "$TEST_MONGODB_URI" --out .prodproof/tmp/dump && mongorestore --uri "$SCRATCH_MONGODB_URI" .prodproof/tmp/dump
```
Never dump production from this tool; never commit dumps (`.prodproof/tmp/` must be ignored; delete it afterwards with the human's consent). Also check user-uploaded files (storage buckets) have a copy, and that migrations in the repo reproduce the schema from scratch (`supabase db reset` on the local stack only).
**Fix:** `MANUAL:` enable provider backups or schedule a dump to separate storage; record the restore steps and the date of the last successful drill in `MANUAL.md`. No backups on a plan that offers none: `accepted-risk` with the scheduled-dump mitigation, otherwise `important`.
**Class:** `no-backups` / `restore-never-tested` / `schema-drift-from-migrations`

## 8. Rate limiting and abuse controls

**Why:** Auth, email-sending, AI and upload endpoints cost money or enable brute force. In-memory counters do not work on serverless (each instance has its own memory). Limits keyed on `X-Forwarded-For` taken verbatim from the client are bypassed by changing the header.
**Probe:** Run the burst loop from `nextjs.md` check 10 against: sign-in, sign-up, password reset, OTP/magic link, contact/invite (email senders), AI/generation, upload, checkout creation. Read the limiter: where is state stored, what is the key, what happens when the store is down (auth should fail closed; read paths may fail open).
**Fix:**
```ts
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
let rl: Ratelimit | undefined;
const limiter = () => (rl ??= new Ratelimit({ redis: Redis.fromEnv(), limiter: Ratelimit.slidingWindow(10, "1 m") }));
export async function limit(key: string) {
  const { success } = await limiter().limit(key);
  if (!success) throw new Response("Too many requests", { status: 429 });
}
// key: user id when signed in; otherwise the platform-set client IP, not a raw client header
```
Add per-user quotas for AI spend and a hard monthly cap at the provider (`MANUAL:`).
**Class:** `no-rate-limit` / `rate-limit-in-memory` / `rate-limit-header-bypass`

## 9. Outbound email

**Why:** Unauthenticated sending domains land in spam; user-controlled content in emails enables phishing from your domain.
**Probe:** Find send calls (`grep -rnE "resend|sendgrid|postmark|nodemailer|ses" app src lib`). Check the from-domain is the app's own and ask whether SPF/DKIM/DMARC are set (`dig +short TXT _dmarc.<domain>` for a deployed domain). Check any endpoint that sends to an arbitrary address with user-supplied text is authenticated and rate limited.
**Class:** `email-domain-unauthenticated` (`MANUAL:`) / `email-relay-abuse`

## 10. Legal pages (drafts, not legal advice)

**Why:** Taking payments and personal data without a privacy policy and terms creates legal exposure and blocks payment-provider and OAuth verification. Non-essential cookies and analytics before consent breach PECR/GDPR for UK/EU visitors.
**Probe:** `curl -s -o /dev/null -w "%{http_code}\n" "$BASE_URL/privacy" "$BASE_URL/terms"`; find footer links. Load the home page in a fresh browser context and list cookies and third-party requests made before any consent click (Playwright `context.cookies()` and `page.on("request")`); analytics or ad trackers firing before consent is a finding. Check account deletion and data export exist or are documented. From the app map, list every processor (database, auth, payments, email, analytics, AI) for the policy.
**Fix:** Add draft `/privacy` and `/terms` pages generated from the app map facts (what is collected, why, processors, retention, contact, deletion). Put this line at the top of each draft and in `MANUAL.md`: "Draft generated by a tool. Not legal advice. Have a qualified person review before launch." Gate non-essential scripts behind consent. Company details, governing law and pricing/refund terms are `MANUAL:`.
**Class:** `legal-pages-missing` / `tracking-before-consent`

## 11. Data lifecycle

**Why:** "Delete my account" that leaves rows, files, subscriptions and API keys behind is both a privacy problem and a security one (credentials outliving the account).
**Probe:** Delete a throwaway test user through the app. Then check: rows in every table from the app map's data model, storage objects, auth provider user, Stripe subscription status, issued API keys/sessions.
**Class:** `credentials-outlive-account` / `incomplete-account-deletion`

## Report

Under `tried` for the `platform` surface list each check with the command run, advisory counts by severity, endpoints burst-tested with the status-code histogram, and every item recorded as "not verified (needs dashboard)" with its `MANUAL.md` entry.
