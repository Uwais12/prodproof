# NextAuth / Auth.js audit

Read this when `.prodproof/stack.json` reports NextAuth (v4, `next-auth`) or Auth.js (v5, `next-auth@5` / `@auth/*`). Read `nextjs.md` first. Option and env names differ between v4 and v5 (`NEXTAUTH_SECRET`/`NEXTAUTH_URL` versus `AUTH_SECRET`/`AUTH_URL`, `getServerSession(authOptions)` versus `auth()`); confirm against the installed version and the provider docs.

## 1. Secret is set, strong, and not shared across environments

**Why:** The secret signs/encrypts session JWTs and CSRF tokens. A weak, committed or default value lets anyone mint a session for any user.
**Probe:** `node "${CLAUDE_PLUGIN_ROOT}/scripts/verify-keys.mjs" --json` (presence, not under `NEXT_PUBLIC_`, not tracked by git). `grep -rnE "secret:\s*['\"]" --exclude-dir=node_modules .` for hardcoded values. Start the production build without the secret: it must refuse to serve sessions rather than fall back. Compare preview and production (names only): they must differ.
**Fix:** `MANUAL:` generate with `openssl rand -base64 32` per environment; rotate if ever committed.
**Class:** `auth-weak-secret` / `secret-in-git`

## 2. Base URL is right for each environment

**Why:** A stale `NEXTAUTH_URL` after a domain change breaks OAuth callbacks and sends email links to the old domain. On Vercel v5 can infer the host; v4 needs the variable set correctly per environment.
**Probe:** Compare `NEXTAUTH_URL`/`AUTH_URL` with the real domain per environment. On the target, start a sign-in and check the `redirect_uri`/callback host in the provider redirect.
**Class:** `env-stale-url` (surface `deploy`)

## 3. Every action and handler checks the session server-side

**Why:** `useSession()` and middleware `withAuth`/`authorized` are UI conveniences. Server actions and route handlers are public endpoints.
**Probe:** `nextjs.md` checks 1 to 4. Compare files calling `getServerSession(`/`auth()` with the full list of actions and handlers:
```bash
grep -rlE "getServerSession\(|[^a-zA-Z]auth\(\)" --include='*.ts' --include='*.tsx' --exclude-dir=node_modules app src lib pages
```
v4 trap: `getServerSession()` called without `authOptions` does not apply your callbacks, so `session.user.id`/`role` may be missing.
**Fix:**
```ts
export async function requireUser() {
  const session = await auth();              // v4: getServerSession(authOptions)
  if (!session?.user?.id) throw new Error("Unauthorized");
  return session.user;
}
```
**Class:** `server-action-no-authn` / `middleware-only-auth`

## 4. Session carries a stable user id, and queries are scoped by it

**Why:** The default session exposes name, email and image only. Apps then scope by email (mutable, and unverified for some providers) or by an id sent from the client.
**Probe:** Read the `jwt` and `session` callbacks: `token.sub`/`user.id` copied to `session.user.id`. Grep data access for filters on `session.user.email`. Run the A-vs-B probes.
**Fix:**
```ts
callbacks: {
  jwt({ token, user }) { if (user) token.id = user.id; return token; },
  session({ session, token }) { session.user.id = token.id as string; return session; },
}
```
**Class:** `idor-unscoped-query`

## 5. Roles in the token are set by the server and refreshed

**Why:** With the JWT strategy, role/plan copied into the token at sign-in stay there until expiry (default 30 days): a demoted admin or a canceled subscriber keeps access. A `jwt` callback that accepts `trigger === "update"` data from the client without validation lets the user set their own role via `useSession().update({ role: "admin" })`.
**Probe:** Read the `jwt` callback for `trigger`/`session` handling. As userB call `update({ role: "admin", plan: "pro" })` from the browser and retry a gated action. Change userA's role in the DB and check when the app notices.
**Fix:** Ignore client-supplied fields on update; re-read role/plan from the database in the callback (or on each privileged check); shorten `session.maxAge`.
**Class:** `forgeable-admin-check` / `stale-session-claims`

## 6. Credentials provider

**Why:** With Credentials you own password storage, brute-force protection, verification and reset.
**Probe:** Read `authorize()`: password compared with bcrypt/argon2/scrypt (never plaintext or a fast hash); returns `null` uniformly for unknown user and wrong password; input validated as strings (Mongo operator injection: see `mongodb.md` check 2). Send 30 wrong passwords for userA: expect lockout or 429. Compare response time and message for known versus unknown emails (enumeration). Check sign-up requires email verification before the account is usable, and that reset tokens are single-use, expiring and hashed at rest.
**Fix:** Rate limit by account and IP (`platform.md`); `bcrypt.compare`; zod-parse credentials.
**Class:** `no-rate-limit` / `weak-password-storage` / `nosql-operator-injection` / `user-enumeration`

## 7. OAuth account linking

**Why:** `allowDangerousEmailAccountLinking: true` links a new OAuth identity to an existing user with the same email. If the provider does not verify emails, that is account takeover. The same applies to custom `signIn` callbacks that match by email.
**Probe:** `grep -rn "allowDangerousEmailAccountLinking" .` and read the `signIn` callback. Check each enabled provider's email-verification guarantee (check the provider docs); for Google, check `profile.email_verified`.
**Fix:** Remove the flag, or allow it only for providers that guarantee verified emails and check the verified claim in `signIn`.
**Class:** `unverified-email-takeover`

## 8. Redirect callback and `callbackUrl`

**Why:** The default `redirect` callback allows same-origin URLs only. Custom callbacks and hand-rolled `router.push(searchParams.get("callbackUrl"))` on a custom sign-in page reintroduce open redirects.
**Probe:** Run the payload loop from `nextjs.md` check 5 with `callbackUrl=` against the sign-in page and `/api/auth/signin`; complete a login with each payload in the browser and record the final URL. Read any custom `redirect` callback and custom sign-in page.
**Fix:** Keep the default, or `return url.startsWith("/") && !url.startsWith("//") ? baseUrl + url : new URL(url).origin === baseUrl ? url : baseUrl`.
**Class:** `open-redirect`

## 9. Cookies and CSRF

**Why:** Overridden cookie options or custom auth-adjacent routes can drop protections the library provides.
**Probe:** `node "${CLAUDE_PLUGIN_ROOT}/scripts/probe-headers.mjs" --url "$BASE_URL" --json` after signing in: session cookie `HttpOnly`, `SameSite=Lax` or stricter, `Secure` and `__Secure-`/`__Host-` prefixes on HTTPS targets. Grep for a custom `cookies:` block in the config. State-changing route handlers that rely on the cookie must not accept cross-site form posts (check `Origin`, or require JSON content type).
**Class:** `insecure-session-cookie` / `csrf-on-route-handler`

## 10. Revocation: sign-out, password change, deletion

**Why:** JWT sessions cannot be revoked server-side by default. After a password reset or account deletion the old cookie works until expiry.
**Probe:** Save userA's cookie from `e2e/.auth/userA.json`. Change the password / delete a throwaway user, then replay a private request with the saved cookie. With the database strategy, confirm session rows are deleted.
**Fix:** Database sessions, or keep a `sessionVersion`/`passwordChangedAt` on the user and reject older tokens in the `jwt` callback; on deletion remove sessions, accounts and API keys, and cancel billing.
**Class:** `session-not-revoked` / `credentials-outlive-account`

## 11. Email (magic link) provider

**Why:** Verification tokens must be single-use and short-lived; the sending route is an email cannon without limits.
**Probe:** Use a link twice; use it after `maxAge`. Request 20 links for one address and for 20 addresses: expect limiting. Confirm links point at the environment's own domain.
**Class:** `no-rate-limit` / `auth-weak-settings`

## 12. Adapter and database

**Why:** `accounts` rows hold OAuth access/refresh tokens; `sessions` hold live session tokens. They must not be readable through the app's own APIs or Supabase RLS.
**Probe:** If the adapter tables live in an exposed Supabase schema, run `probe-rls.mjs --tables users,accounts,sessions,verification_tokens`. Check no API returns whole user/account documents (`nextjs.md` check 8). Check unique index on user email.
**Class:** `rls-disabled` / `overexposed-props`

## 13. Debug and pages

**Why:** `debug: true` logs tokens; default error pages can leak provider errors.
**Probe:** `grep -rn "debug:" <auth config>`; visit `/api/auth/error?error=Configuration` and `/api/auth/providers`.
**Class:** `auth-debug-enabled` (minor)

## Report

Under `tried` for the `auth` surface list the version detected, strategy (jwt/database), providers enabled, each check run, and anything "not verified".
