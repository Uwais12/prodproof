# Next.js access control, platform and performance audit

Read this for every Next.js app, whatever the auth provider. It covers the provider-independent part of the `auth` surface, plus `platform` and `performance` checks that live in app code. Then read the one `auth-*.md` that matches `.prodproof/stack.json`.

Setup: `BASE_URL` is `baseUrl` from `.prodproof/target.json`. Use cookies from `e2e/.auth/userA.json` and `e2e/.auth/userB.json`. Foreign rows tagged `prodproof-test` must exist.

## 1. Every server action is a public endpoint

**Why:** Each exported function in a `"use server"` file is reachable by a POST with a `Next-Action` header, whether or not any UI calls it. Middleware does not reliably protect it. Each needs authentication, authorization and input validation inside the function.
**Probe:** Enumerate, then read each one:
```bash
grep -rlE "^['\"]use server['\"]" --include='*.ts' --include='*.tsx' --exclude-dir=node_modules app src lib
grep -rnE "['\"]use server['\"]" --include='*.tsx' --exclude-dir=node_modules app src   # inline actions
```
For each exported action: is the session read inside it; is the resource scoped to that user; are arguments parsed (zod) rather than typed? Then attack: drive the UI as userA with Playwright, capture the action request (`page.on("request")`, header `next-action`), and replay it (a) with no cookies, (b) with userB's cookies and userA's ids. Expect an auth error and no DB change.
**Fix:**
```ts
"use server";
export async function deleteInvoice(input: unknown) {
  const user = await requireUser();                       // throws/redirects when signed out
  const { id } = z.object({ id: z.string().uuid() }).parse(input);
  const res = await db.invoice.deleteMany({ where: { id, userId: user.id } });
  if (res.count === 0) throw new Error("Not found");
}
```
Leave an invariant test: every export in a `"use server"` file calls `requireUser` (or is on an explicit allowlist).
**Class:** `server-action-no-authn` / `server-action-no-authz`

## 2. Route handlers check auth themselves

**Why:** Same as above for `app/**/route.ts` and `pages/api/**`.
**Probe:**
```bash
find app src/app pages/api src/pages/api -name 'route.ts' -o -name 'route.js' -o -path '*pages/api/*' 2>/dev/null
```
For each method of each route: `curl -s -i -X <METHOD> "$BASE_URL/<path>"` with no cookie. Any 2xx on a private route is a finding. Record intentionally public routes (webhooks, health) and check they have their own control (signature, secret).
**Class:** `route-handler-no-authn`

## 3. Middleware is not the only gate

**Why:** Matchers miss paths, rewrites and new routes; middleware-bypass advisories recur; server actions and direct data fetching do not pass through page-level redirects.
**Probe:** Read the middleware matcher and list routes it does not cover. Temporarily assume middleware is absent: does each private page/layout, action and handler still check the session server-side? Request private pages with `curl -s -i` and no cookies, and fetch the RSC payload (`-H "RSC: 1"`): no private data in either body.
**Fix:** Check auth at the data access layer (a `requireUser()` used by every query/action); keep middleware as a convenience redirect.
**Class:** `middleware-only-auth`

## 4. IDOR: A versus B on every resource

**Why:** Authenticated is not authorized.
**Probe:** For every route/action that takes an id (path, query, body, header), as userB with userA's id: read, update, delete, and create-with-foreign-parent (e.g. add a comment to userA's project). Include indirect keys: slugs, idempotency keys, upload paths, export/download URLs, tenant/org headers (`x-tenant-id`, `x-org-id`) and ids inside JSON bodies.
```bash
curl -s -i "$BASE_URL/api/invoices/$USERA_INVOICE_ID" -H "Cookie: $USERB_COOKIE"
```
Expect 404 (preferred) or 403, and verify in the DB that nothing changed. Save both the request and the DB check as evidence.
**Fix:** Put the owner in the query (`where id = ? and user_id = ?`); derive tenant from the session's membership, never from a header.
**Class:** `idor-unscoped-query` / `tenant-header-spoofing`

## 5. Open redirects

**Why:** `redirect(searchParams.next)` after login sends users to an attacker's site with your domain in the link.
**Probe:** `grep -rnE "(next|redirect|returnTo|return_to|callbackUrl|redirect_url|continue)\b" app src lib middleware.ts`. For each parameter, signed out and signed in:
```bash
for p in 'https://evil.example' '//evil.example' '/\evil.example' '/%5Cevil.example' '/%2F%2Fevil.example' 'https:evil.example' '/\t/evil.example'; do
  curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" --get "$BASE_URL/login" --data-urlencode "next=$p"
done
```
Also complete a real login with each payload in the browser and record the final URL. Any navigation off-origin is a finding.
**Fix:**
```ts
export function safeNext(next: string | null, fallback = "/") {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return fallback;
  try {
    const u = new URL(next, "http://localhost");
    return u.origin === "http://localhost" ? u.pathname + u.search + u.hash : fallback;
  } catch { return fallback; }
}
```
**Class:** `open-redirect`

## 6. Cross-user cache leaks

**Why:** `unstable_cache`, `"use cache"`, `fetch` caching, static rendering or a CDN `Cache-Control: public` on per-user data serves userA's page to userB.
**Probe:** Use a production build (`npm run build && npm start`), not dev. Load each private page and API response as userA, then as userB, then signed out; diff the bodies for userA's markers (email, row titles tagged `prodproof-test`). Check `Cache-Control` on private responses with `curl -s -I`. Grep: `unstable_cache|"use cache"|revalidate|force-static|force-cache|s-maxage`. Check cache keys include the user id.
**Fix:** Do not cache per-user data across requests, or key it by user id; reading `cookies()`/`headers()` makes a route dynamic; `Cache-Control: private, no-store` on private API responses.
**Class:** `cross-user-cache-leak`

## 7. Forgeable admin and role checks

**Why:** `cookies().get("admin")?.value === "1"`, a role read from a client-writable field, or a hidden route with no check.
**Probe:** `grep -rnE "isAdmin|role|admin" app src lib middleware.ts`. As userB set the cookie/header/localStorage flag by hand and request every admin route and action. Try a hardcoded default password if the admin route has its own login.
**Fix:** Derive role server-side from the session and the database on every request; sign anything stored in a cookie.
**Class:** `forgeable-admin-check`

## 8. Secrets and server data crossing to the client

**Why:** `NEXT_PUBLIC_*` is inlined into the bundle; props passed from server to client components are serialized into the HTML (whole user rows with hashes, tokens, internal fields).
**Probe:** `node "${CLAUDE_PLUGIN_ROOT}/scripts/verify-keys.mjs" --json`; `npm run build && node "${CLAUDE_PLUGIN_ROOT}/scripts/scan-bundle.mjs" --build-dir .next --json`. View source of signed-in pages and search the flight data for fields the UI does not show. Check server-only modules import `"server-only"`.
**Fix:** Select only needed columns before passing props; `import "server-only"` in data/SDK modules.
**Class:** `secret-in-client` / `overexposed-props`

## 9. Input validation and unsafe sinks

**Why:** TypeScript types are not runtime checks.
**Probe:** Send wrong types, missing fields, huge strings, negative numbers and unicode to each action/route; expect 4xx, never 500. Grep for `dangerouslySetInnerHTML`, `eval(`, raw SQL string building, server-side `fetch(` of user-supplied URLs (SSRF), and file uploads without size/type limits.
**Class:** `input-not-validated` / `xss-unsafe-html` / `ssrf-user-url`

## 10. Rate limiting

**Why:** Unlimited sign-in, sign-up, password reset, OTP, AI and email-sending endpoints invite brute force and cost abuse. Limits keyed on a client-controlled header are bypassable.
**Probe:** Send 30 rapid requests to each sensitive endpoint; expect 429 at some point. Repeat rotating `X-Forwarded-For` values: the limit must still hold on a deployed target (locally, read the code to see which header it trusts).
```bash
for i in $(seq 1 30); do curl -s -o /dev/null -w "%{http_code}\n" -X POST "$BASE_URL/api/<endpoint>" -H "Content-Type: application/json" -d '{}'; done | sort | uniq -c
```
**Fix:** A shared store limiter (e.g. `@upstash/ratelimit`) keyed on user id when signed in, otherwise the platform-provided client IP; fail closed for auth endpoints. See `platform.md`.
**Class:** `no-rate-limit` / `rate-limit-header-bypass`

## 11. Error handling: boundaries, 404, 500

**Why:** A thrown error should show a recoverable page, not a blank screen or a stack trace.
**Probe:** Check `app/error.tsx`, `app/global-error.tsx`, `app/not-found.tsx` exist. `curl -s -i "$BASE_URL/definitely-not-a-page"` must be 404 (not 200). Request a detail page with a nonexistent id: 404. Force a server error on a production build and confirm the body has no stack, SQL or env names.
**Class:** `missing-error-boundary` / `soft-404` / `error-leaks-internals` (surface `platform`)

## 12. Lazy clients and env validation

**Why:** Module-top SDK clients break builds and read empty env on the platform; unvalidated env fails late.
**Probe/Fix:** See `vercel.md` checks 2 and 3. **Class:** `sdk-client-at-module-top` / `env-not-validated`

## 13. Performance

**Why:** Slow key journeys lose users and hit function limits.
**Probe:** On a production build:
```bash
npx lighthouse "$BASE_URL/" --output=json --output-path=.prodproof/evidence/lighthouse-home.json --chrome-flags="--headless" --quiet
```
Budgets: LCP ≤ 2.5 s, CLS ≤ 0.1, INP ≤ 200 ms (INP needs field data or an interaction trace; use Total Blocking Time as the lab proxy). Read the route sizes printed by `next build` and flag heavy client bundles (whole icon/date/chart libraries, `"use client"` at layout level). N+1: enable query logging, load each list page, count queries; a count that grows with rows is a finding. Check list endpoints paginate and images use `next/image` with sizes.
**Fix:** Dynamic import heavy client components, fetch in parallel, batch queries (`in (...)`/join), add indexes.
**Class:** `cwv-budget-exceeded` / `bundle-too-large` / `n-plus-one-query` (surface `performance`)

## Report

Under `tried` for the `auth` surface, `tried` for the `platform` surface and `tried` for the `performance` surface list the actions and routes enumerated (counts), which were attacked as anon and as userB, the redirect parameters tested, and pages diffed for cache leaks.
