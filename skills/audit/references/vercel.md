# Vercel deploy and environment audit

Read this when `.prodproof/stack.json` reports Vercel as the host. This is the `deploy` surface. Never run `vercel --prod`, `vercel env rm`, or `vercel rm`. Read-only CLI calls and requests to a preview URL only. Anything that needs the dashboard becomes a `MANUAL:` fix.

## 1. Preview and production use different data and keys

**Why:** A preview deployment wired to the production database or live Stripe keys means every PR and every test mutates real data.
**Probe:**
```bash
vercel env ls preview
vercel env ls production
vercel env ls development
```
Compare names per environment, then for the resource-identifying keys (database URL/host, Supabase project ref, Stripe key mode, Clerk instance) determine whether preview equals production without printing values: `vercel env pull .prodproof/tmp.preview.env --environment=preview`, then `node "${CLAUDE_PLUGIN_ROOT}/scripts/verify-keys.mjs" --env .prodproof/tmp.preview.env --json`, then delete the pulled file. Never `cat` it. If the CLI is not linked or not logged in, ask the human and record "not verified".
**Fix:** `MANUAL:` separate database/branch, Stripe test keys and auth dev instance for Preview. Critical when preview shares the production database.
**Class:** `preview-uses-prod-db` / `preview-uses-live-keys`

## 2. Env completeness and validation at boot

**Why:** A variable missing in one environment fails at the first request that needs it, in production, often silently (`undefined` in a URL). Stale values survive domain changes (`NEXTAUTH_URL`, `NEXT_PUBLIC_APP_URL`, webhook URLs).
**Probe:** List every variable the code reads and diff against each environment:
```bash
grep -rhoE "process\.env\.[A-Z0-9_]+" --include='*.ts' --include='*.tsx' --include='*.mjs' --include='*.js' --exclude-dir=node_modules --exclude-dir=.next . | sort -u
```
Check for a validated env module (zod or similar) imported at startup. Check URL-type variables against the real domain.
**Fix:**
```ts
// env.ts
import "server-only";
import { z } from "zod";
export const env = z.object({
  DATABASE_URL: z.string().url(),
  STRIPE_SECRET_KEY: z.string().startsWith("sk_"),
  CRON_SECRET: z.string().min(16),
}).parse(process.env);
```
Validate lazily (on first use or in `instrumentation.ts`), not in a way that breaks `next build` (check 3).
**Class:** `env-missing` / `env-not-validated` / `env-stale-url`

## 3. Build does not need secrets

**Why:** SDK clients created at module top level (`new Stripe(process.env.X!)`, `new Resend()`, `createClient(...)`) run during build-time page data collection and crash the deploy when a secret is absent, or read an empty value that then sticks.
**Probe:**
```bash
env -i PATH="$PATH" HOME="$HOME" npm run build
grep -rnE "^(export )?const \w+ = (new \w+\(|create\w*Client\()" --include='*.ts' --exclude-dir=node_modules app src lib
```
Supply only `NEXT_PUBLIC_*` placeholders if the build needs them. A crash naming a secret is a finding.
**Fix:**
```ts
let stripe: Stripe | undefined;
export const getStripe = () => (stripe ??= new Stripe(process.env.STRIPE_SECRET_KEY!));
```
**Class:** `sdk-client-at-module-top`

## 4. Secrets in the client bundle and in git

**Why:** `NEXT_PUBLIC_*` values and anything imported into client components ship to every visitor. Secrets committed once stay in history.
**Probe:**
```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/verify-keys.mjs" --json           # NEXT_PUBLIC_ secrets, env files tracked by git
npm run build && node "${CLAUDE_PLUGIN_ROOT}/scripts/scan-bundle.mjs" --build-dir .next --json
git ls-files | grep -E "(^|/)\.env" 
git log --all --oneline --diff-filter=A -- '.env' '.env.*' | head
```
For history, run a dedicated scanner if installed (`gitleaks detect --redact`, `trufflehog git file://. --only-verified`); always use the redacting mode. Also grep docs and README for `whsec_`, `sk_`, connection strings.
**Fix:** Remove from client, rename without `NEXT_PUBLIC_`, add `.env*` to `.gitignore`. Any exposed secret must be rotated: `MANUAL:` with the provider's rotation steps. Removing the file does not un-leak it.
**Class:** `secret-in-client` / `secret-in-git`

## 5. Cron routes fail closed

**Why:** Cron routes are public URLs. `if (secret && header !== secret)` skips the check when the variable is unset.
**Probe:** Read `vercel.json` `crons` and each route. Then:
```bash
curl -s -i "$BASE_URL/api/cron/<name>"
curl -s -i "$BASE_URL/api/cron/<name>" -H "Authorization: Bearer wrong"
```
Both must be 401 with no side effect. Restart the app with `CRON_SECRET` unset and repeat: still 401 (or 500), never 200.
**Fix:**
```ts
const secret = process.env.CRON_SECRET;
if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
  return new Response("unauthorized", { status: 401 });
}
```
**Class:** `cron-no-secret`

## 6. Deployment Protection

**Why:** Unprotected previews expose unfinished features, debug output and test data, and get indexed.
**Probe:** `curl -s -i <preview url>` without credentials: expect a redirect to Vercel authentication or 401. Ask the human for the Deployment Protection setting and any protection exceptions or bypass tokens in use. Coverage depends on plan (some plans protect only previews, not production); check the provider docs.
**Report:** Previews unprotected: `important`, `MANUAL:` enable it. Production not coverable on the current plan: `accepted-risk` with mitigation (app-level auth on every private route, noindex on previews) and the upgrade that removes it.
**Class:** `deployment-protection-off`

## 7. Previews are not indexed

**Why:** Preview and `*.vercel.app` URLs compete with the real domain in search.
**Probe:** `node "${CLAUDE_PLUGIN_ROOT}/scripts/probe-headers.mjs" --url <preview url> --json`; look for `x-robots-tag: noindex` (Vercel adds it to preview deployments by default; verify rather than assume, and check the production `*.vercel.app` alias separately). Check `robots.ts` and canonical URLs use the real domain.
**Fix:** In `robots.ts`, disallow all when `process.env.VERCEL_ENV !== "production"`; set `metadataBase` to the production domain.
**Class:** `preview-indexed` (surface `seo` or `deploy`)

## 8. Security headers and cookies

**Why:** Missing CSP, framing protection and cookie flags turn small bugs into account takeover.
**Probe:** `node "${CLAUDE_PLUGIN_ROOT}/scripts/probe-headers.mjs" --url "$BASE_URL" --json` on the home page, a signed-in page and an API route. Expect: `Content-Security-Policy`, `Strict-Transport-Security` (deployed targets), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `frame-ancestors` or `X-Frame-Options`, `Permissions-Policy`; no `x-powered-by`; session cookies `HttpOnly; Secure; SameSite`; no public `.map` files.
**Fix:**
```ts
// next.config.ts
poweredByHeader: false,
productionBrowserSourceMaps: false,
async headers() {
  return [{ source: "/(.*)", headers: [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  ] }];
}
```
Add CSP in report-only mode first; a nonce-based CSP needs middleware (see the Next.js docs). Re-run the UI tests after enabling it.
**Class:** `missing-security-headers` (CSP missing: `important`; the rest usually `minor`)

## 9. Function duration and timeouts

**Why:** AI calls, PDF generation and webhooks exceed the default function limit and die mid-write.
**Probe:** `grep -rn "maxDuration" app src vercel.json`. Time the slow routes locally (`curl -w '%{time_total}\n'`). Compare with the plan's limit (check the provider docs). Look for outbound `fetch` with no timeout.
**Fix:** `export const maxDuration = 60;` on the route, `AbortSignal.timeout(ms)` on fetches, move long work to a queue or background function.
**Class:** `serverless-timeout`

## 10. Middleware scope

**Why:** Middleware that calls the auth provider on every request, including static assets and images, adds latency and burns quota; a matcher that is too narrow leaves routes unprotected.
**Probe:** Read `middleware.ts` (`proxy.ts` on newer Next versions) `config.matcher`. Request `/_next/static/...` and an image and check whether middleware ran (response headers, logs).
**Fix:** `matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|svg|webp|ico|txt|xml)$).*)"]`
**Class:** `middleware-on-static-assets`

## 11. Image optimisation quota

**Why:** Optimising user-uploaded or unbounded remote images exhausts the plan quota; images then fail with 402.
**Probe:** Read `images` in `next.config`: wildcard `remotePatterns`, many `sizes`, user-generated sources. Ask for current usage.
**Fix:** Tight `remotePatterns`; `unoptimized` for user uploads or already-sized assets; long `minimumCacheTTL`. Plan-limit exposure is `accepted-risk` with the mitigation stated.
**Class:** `image-optimization-quota`

## 12. Abuse protection on expensive endpoints

**Why:** Sign-up, checkout and AI endpoints attract bots that cost money.
**Probe:** See `platform.md` rate limiting. Check whether a bot-protection product (e.g. Vercel BotID, a CAPTCHA) guards these routes; check the provider docs for setup.
**Class:** `no-bot-protection` (usually `important` for paid AI calls)

## 13. Served commit is the expected commit

**Why:** Auditing a stale deployment proves nothing.
**Probe:** `vercel inspect <preview url>` (or the deployment page) and compare the git sha with `git rev-parse HEAD`. If the app exposes a version/health endpoint, compare that too.
**Class:** not a finding; record in `tried` for the `deploy` surface. Missing health endpoint: see `platform.md`.

## Report

Under `tried` for the `deploy` surface list each check, which environments were compared, and every item marked "not verified (needs dashboard)" with its `MANUAL.md` entry.
