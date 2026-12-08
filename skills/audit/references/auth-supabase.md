# Supabase Auth audit

Read this when `.prodproof/stack.json` reports Supabase Auth. Read `nextjs.md` first and `supabase.md` for RLS. Probe the local stack (`supabase start`; emails land in the local mail catcher, Mailpit on current CLI versions) or a non-production project.

## 1. Server code uses `getUser()`, not `getSession()`

**Why:** On the server, `getSession()` returns whatever is in the cookie without contacting the Auth server; the user object inside it is not verified. Authorization decisions built on it can be forged. `getUser()` validates with the Auth server; `getClaims()` verifies the JWT signature (when asymmetric signing keys are configured; check the provider docs).
**Probe:**
```bash
grep -rnE "getSession\(\)" --include='*.ts' --include='*.tsx' --exclude-dir=node_modules app src lib middleware.ts
```
Flag each server-side use that feeds an access decision or a user id into a query.
**Fix:**
```ts
const supabase = await createClient();            // @supabase/ssr server client bound to cookies
const { data: { user } } = await supabase.auth.getUser();
if (!user) redirect("/login");
```
**Class:** `auth-unverified-session`

## 2. SSR client and middleware are set up correctly

**Why:** With `@supabase/ssr`, middleware must refresh the token and write cookies on both request and response. A wrong setup causes random sign-outs or, worse, a module-scope client shared between users.
**Probe:** Read the server client factory: created per request (never at module scope), uses `cookies()` `getAll`/`setAll`. Read middleware: calls `supabase.auth.getUser()` and returns the response that carries the refreshed cookies; matcher excludes static assets (see `vercel.md` check 10). Deprecated `@supabase/auth-helpers-nextjs` in `package.json` is a `minor` finding. Run the cache-leak diff from `nextjs.md` check 6.
**Class:** `shared-server-client` (critical if module-scope) / `middleware-on-static-assets`

## 3. Every action and handler checks the user

**Why:** RLS protects tables reached through the user's client. It does not protect code that uses the service-role client, calls Stripe, sends email or touches storage with elevated rights.
**Probe:** `nextjs.md` checks 1 to 4. Additionally list all service-role uses (`supabase.md` check 7) and confirm each is preceded by `getUser()` and scoped.
**Class:** `server-action-no-authn` / `service-role-in-user-path`

## 4. Auth callback and confirm routes

**Why:** `/auth/callback` (code exchange) and `/auth/confirm` (token hash) usually end with `redirect(next)`: a classic open redirect. Mishandled errors leave users half signed in.
**Probe:** Run the payload loop from `nextjs.md` check 5 against both routes with `next=` (and `redirect_to=`). Call them with a missing, garbage and reused `code`/`token_hash`: expect a redirect to an error page, never a 500 or a session.
**Fix:** Sanitize `next` with a same-origin check (`safeNext` in `nextjs.md`). In the dashboard, keep the redirect allow list exact (no broad wildcards): `MANUAL:`.
**Class:** `open-redirect`

## 5. Email confirmation is on, and unverified users get nothing

**Why:** With confirmation off, anyone can sign up as `victim@example.com`, then inherit invites, org memberships or a Stripe customer matched by email.
**Probe:** Local: read `supabase/config.toml` `[auth.email] enable_confirmations` (and `double_confirm_changes`, `secure_password_change`). Hosted: ask the human or read the Auth settings. Dynamic: sign up a new address on the target; if a session is returned without clicking the email link, confirmation is off. Then check whether the app matches anything by email (`grep -rnE "\.eq\(['\"]email" app src lib`) and whether policies or code require `email_confirmed_at`.
**Fix:** `MANUAL:` enable "Confirm email" in the hosted project; set it in `config.toml` for local. Never link records by an unverified email.
**Class:** `unverified-email-takeover`

## 6. OTP and link expiry, password policy

**Why:** Long-lived magic links and OTPs are replayable from an inbox or logs; weak minimum password length invites stuffing.
**Probe:** `config.toml`: `otp_expiry`, `minimum_password_length`, password requirements; hosted values from the dashboard. Use a magic link twice (second use must fail). Use a link after requesting a newer one.
**Fix:** `MANUAL:` OTP expiry of an hour or less, sensible password minimum, leaked-password protection if the plan offers it (check the provider docs).
**Class:** `auth-weak-settings`

## 7. Custom SMTP and email rate limits

**Why:** The built-in email service is for testing: very low hourly limits and restricted recipients. Production sign-ups silently fail to receive confirmation mail.
**Probe:** Ask/read whether custom SMTP is configured for the production project and what the auth email rate limit is. Locally confirm the email templates link to the app's `/auth/confirm` route with the right site URL.
**Fix:** `MANUAL:` configure custom SMTP (the app's email provider), set Site URL and redirect URLs to the production domain.
**Class:** `auth-default-smtp` (important before launch)

## 8. Roles come from `app_metadata` or a table, never `user_metadata`

**Why:** Users can write their own `user_metadata` with `auth.updateUser({ data })`, and it is copied into the JWT.
**Probe:** `grep -rnE "user_metadata|raw_user_meta_data" app src lib supabase`. If used in a gate or policy: as userB call `supabase.auth.updateUser({ data: { role: "admin" } })` on the target, refresh the session, retry the admin action.
**Fix:** Roles in a table without client write access, or `app_metadata` set with the admin API from server code.
**Class:** `auth-user-metadata-trusted`

## 9. Sign-out, password reset and deletion end access

**Why:** Access tokens are JWTs valid until they expire; sign-out revokes refresh tokens only. Deleted users' tokens keep working against RLS until expiry, and their rows remain unless cascaded.
**Probe:** Save userA's access token. Sign out with scope `global`, replay a request: note that it works until expiry and record the JWT expiry setting. Delete a throwaway test user with the admin API: confirm owned rows are removed (`on delete cascade` to `auth.users`), storage objects handled, Stripe subscription canceled, and API keys the app issued are revoked.
**Fix:** Keep JWT expiry short (default one hour or less); `references auth.users(id) on delete cascade`; a deletion routine that covers storage and billing.
**Class:** `credentials-outlive-account` / `session-not-revoked`

## 10. Reset-password and email-change flows

**Why:** A reset page that updates the password for whoever is signed in, or an email change without re-confirmation, is an account takeover path.
**Probe:** Walk the reset flow in the browser with the local mail catcher; try the update-password route with no recovery session and as userB with userA's link reused. Change email and confirm both old and new addresses are asked when `double_confirm_changes` is on.
**Class:** `password-reset-weak`

## 11. Rate limits and abuse

**Why:** Sign-up and OTP endpoints are hit directly on the Supabase URL, bypassing your app.
**Probe:** Record the project's Auth rate limits and whether CAPTCHA is enabled. For your own routes run `nextjs.md` check 10. Do not flood a hosted project; a handful of requests locally is enough.
**Fix:** `MANUAL:` enable CAPTCHA for sign-up/sign-in if abuse is plausible; tune rate limits.
**Class:** `no-rate-limit`

## 12. OAuth providers and anonymous sign-ins

**Why:** Dev OAuth credentials in production, wildcard redirect URLs, and enabled anonymous sign-ins (anonymous users have the `authenticated` role, so `to authenticated` policies apply to them).
**Probe:** List enabled providers (`config.toml`, dashboard). If anonymous sign-ins are enabled: `curl -s -X POST "$SUPABASE_URL/auth/v1/signup" -H "apikey: $ANON" -H "Content-Type: application/json" -d '{}'` on the local stack, then run `probe-rls.mjs` with that JWT as `--jwt-b`.
**Fix:** Disable what is unused; restrict policies with the `is_anonymous` JWT claim where needed (check the provider docs).
**Class:** `anonymous-users-as-authenticated`

## Report

Under `tried` for the `auth` surface list each check, settings read from `config.toml` versus "not verified (needs dashboard)", and the flows walked with the mail catcher.
