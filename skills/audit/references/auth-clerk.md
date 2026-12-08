# Clerk auth audit

Read this when `.prodproof/stack.json` reports Clerk as the auth provider. Read `nextjs.md` first; this file adds only what is Clerk-specific. Use a Clerk development instance only: `node "${CLAUDE_PLUGIN_ROOT}/scripts/verify-keys.mjs" --live --json` must report test/dev keys and no `block` items. Clerk APIs change between major versions; confirm names against the installed `@clerk/nextjs` version and the provider docs.

## 1. Middleware is not the authorization layer

**Why:** `clerkMiddleware()` protects nothing by default. Route protection via `createRouteMatcher` in middleware is a convenience: new routes outside the matcher are public, and server actions and route handlers still need their own check. Older `authMiddleware` is deprecated.
**Probe:** Read `middleware.ts` (or `proxy.ts`): which matchers call `auth.protect()`; list every private route outside them. Then, as in `nextjs.md` checks 1 to 3, request every private page, handler and action with no cookies.
```bash
grep -rnE "auth\(\)|currentUser\(\)|auth\.protect\(" --include='*.ts' --include='*.tsx' --exclude-dir=node_modules app src lib | wc -l
```
Compare the files that call `auth()` with the full list of actions and handlers; each one missing is a candidate.
**Fix:**
```ts
import { auth } from "@clerk/nextjs/server";
export async function requireUserId() {
  const { userId } = await auth();
  if (!userId) throw new Error("Unauthorized");
  return userId;
}
```
Call it at the top of every action/handler and in the data layer.
**Class:** `middleware-only-auth` / `server-action-no-authn`

## 2. Authorization uses the Clerk user id from the session, nothing else

**Why:** A `userId` taken from the request body, a query parameter or a client-set header is attacker-controlled.
**Probe:** `grep -rnE "userId|user_id|clerkId" app src lib` and trace where each value originates. Run the A-vs-B probes from `nextjs.md` check 4 with userB's session and userA's ids.
**Fix:** Take `userId` (and `orgId`) only from `auth()`; scope every query with it.
**Class:** `idor-unscoped-query`

## 3. Roles and plans live in server-controlled metadata

**Why:** `unsafeMetadata` is writable from the browser (`user.update({ unsafeMetadata })`). Roles, plan or admin flags stored there are forgeable. `publicMetadata` is readable by the client but writable only from the backend; `privateMetadata` is backend-only.
**Probe:** `grep -rnE "unsafeMetadata|publicMetadata|privateMetadata|sessionClaims" app src lib`. If any gate reads `unsafeMetadata`: as userB, in the browser console on the dev instance run `await window.Clerk.user.update({ unsafeMetadata: { role: "admin", plan: "pro" } })`, reload, and retry the gated action. Also check that code writing `publicMetadata` (backend) is itself behind an authorization check.
**Fix:** Store role/plan in your database or in `publicMetadata` set by the server (webhook from Stripe, admin action); read it server-side.
**Class:** `auth-user-metadata-trusted` / `forgeable-admin-check`

## 4. Organizations: tenant comes from the session

**Why:** With Clerk Organizations, the active `orgId` and `orgRole` are in the session. Apps that accept an org id from the URL or a header without checking membership leak across tenants.
**Probe:** As userB (member of org B only) request org A's resources by id/slug in the path and in any tenant header. Check role-gated actions as a basic member.
**Fix:** Compare the path org with `auth().orgId`; use `auth().has({ role: … })` or the equivalent permission check for role gates (check the provider docs for the current signature).
**Class:** `tenant-header-spoofing` / `org-role-not-checked`

## 5. Clerk webhooks are verified and idempotent

**Why:** User sync (`user.created`, `user.updated`, `user.deleted`) arrives through Svix-signed webhooks. An unverified endpoint lets anyone create or delete user rows.
**Probe:** Find the route (`grep -rnE "svix|verifyWebhook|CLERK_WEBHOOK" app src lib`).
```bash
curl -s -i -X POST "$BASE_URL/api/webhooks/clerk" -H "Content-Type: application/json" \
  -d '{"type":"user.deleted","data":{"id":"user_prodproof_test_fake"}}'
```
Expect 4xx and no DB change. Repeat with made-up `svix-id`, `svix-timestamp`, `svix-signature` headers. Read the handler: verification must run on the raw body.
**Fix:** Use Clerk's `verifyWebhook(req)` helper or the `svix` library's `Webhook(secret).verify(rawBody, headers)`; make writes upserts keyed on the Clerk user id.
**Class:** `webhook-unverified`

## 6. Database rows keyed to Clerk users stay consistent

**Why:** If the local user row is created only by webhook, the first request after sign-up can race it; if it is created lazily, deletes may never propagate.
**Probe:** Sign up a fresh test user and immediately hit a route that needs the row. Delete a test user in the dev instance (or via the backend API) and check: local rows removed or anonymized, Stripe subscription canceled, and the old session cookie rejected (`curl` a private route with the saved cookie: expect 401/redirect).
**Fix:** Upsert on first authenticated request as well as on webhook; handle `user.deleted`.
**Class:** `user-sync-race` / `credentials-outlive-account`

## 7. Email verification and account linking

**Why:** If sign-up does not require a verified email, or the app links accounts/customers by email, someone can register a victim's address and inherit their invites, org membership or Stripe customer.
**Probe:** Ask the human (or read the dev instance settings) whether email verification is required at sign-up and for email changes. In code: `grep -rnE "emailAddresses|primaryEmailAddress" app src lib` and check that lookups by email require `verification.status === "verified"`. Try to accept an invite addressed to userA while signed in as userB.
**Fix:** `MANUAL:` require verification in the Clerk dashboard; in code, never match on unverified emails; bind invites to the verified address.
**Class:** `unverified-email-takeover`

## 8. Redirect parameters

**Why:** Custom sign-in pages often read `redirect_url` and redirect by hand.
**Probe:** Run the payload loop from `nextjs.md` check 5 against `/sign-in` and `/sign-up` with `redirect_url`, and against any custom post-auth handler. Check the allowed-redirect-origins configuration (check the provider docs for the current setting name).
**Class:** `open-redirect`

## 9. Keys and instance separation

**Why:** Production keys in development break the safety model; dev keys in production have strict limits and a dev banner.
**Probe:** `verify-keys.mjs` classifies `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` and blocks a live secret key locally and any secret under `NEXT_PUBLIC_`. Compare key mode per Vercel environment as in `vercel.md` check 1. Check `CLERK_SECRET_KEY` and the webhook signing secret never appear in the bundle (`scan-bundle.mjs`).
**Fix:** `MANUAL:` production instance with its own keys and domain for Production; dev instance for Preview and local.
**Class:** `preview-uses-live-keys` / `dev-keys-in-production`

## 10. Rate limiting and bot protection on auth

**Why:** Clerk rate-limits its own endpoints, but your custom routes around auth (invite, waitlist, contact, AI) are yours to limit.
**Probe:** `nextjs.md` check 10 against those routes. Ask whether bot sign-up protection is enabled in the instance.
**Class:** `no-rate-limit`

## 11. Session revocation

**Why:** After password reset, sign-out everywhere or user deletion, old sessions must stop working within the token lifetime.
**Probe:** Save userA's cookie, revoke the session from the dev instance (dashboard or backend API), wait past the short session-token lifetime (about a minute; check the provider docs), replay a private request: expect 401/redirect. If the app caches auth results itself, this is where it shows.
**Class:** `session-not-revoked`

## Report

Under `tried` for the `auth` surface list: number of actions/handlers checked for `auth()`, metadata fields used for gating, webhook probes, and settings recorded as "not verified (needs dashboard)" with their `MANUAL.md` entries.
