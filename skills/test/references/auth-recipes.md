# Auth recipes for tests

Read this when you fill in `e2e/auth.setup.ts`. Read only the section for the provider in `.prodproof/stack.json` (`auth`).

The template has three provider blocks selected by `PRODPROOF_AUTH` (`clerk` | `supabase` | `nextauth`). Keep one, delete the other two and the switch. Each role (`userA`, `userB`) ends with `page.context().storageState({ path: 'e2e/.auth/<role>.json' })` after proving a private route loads. The template refuses to run when `BASE_URL` is not localhost or a `*.vercel.app` preview, or when a Stripe/Clerk key variable holds a live-shaped value.

Rules for every provider:

- Sign in programmatically for the suite; cover the real sign-in UI in exactly one dedicated spec (category A).
- Test users are created by the seed, tagged `prodproof-test`, and deleted by teardown.
- Passwords and secrets come from env. Never write them into a spec or print them.
- Specs choose a role with `test.use({ storageState: 'e2e/.auth/userB.json' })`; anonymous is `{ cookies: [], origins: [] }`.

## Clerk

Development instance only (`pk_test_` / `sk_test_` keys). `@clerk/testing` issues a Testing Token that bypasses bot detection; without it sign-ins from automation get blocked.

```bash
npm i -D @clerk/testing
```

Env for the test process: the publishable key (`CLERK_PUBLISHABLE_KEY` or `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`) and `CLERK_SECRET_KEY`. Check the provider docs for the exact variable names your `@clerk/testing` version reads.

```ts
import { clerk, clerkSetup, setupClerkTestingToken } from '@clerk/testing/playwright';

setup('authenticate userA', async ({ page }) => {
  await clerkSetup();                 // once per run; fetches the Testing Token
  await page.goto('/');               // a page that loads Clerk; signIn needs window.Clerk
  await clerk.signIn({
    page,
    signInParams: { strategy: 'password', identifier: process.env.E2E_USER_A_EMAIL!, password: process.env.E2E_USER_A_PASSWORD! },
  });
  await page.goto('/dashboard');
  await page.context().storageState({ path: 'e2e/.auth/userA.json' });
});
```

- Create the two users in the dev instance first (Clerk Backend API `users.createUser` from the seed, or the dashboard) with password auth enabled. If the instance has no password strategy, use the email-code strategy with a `+clerk_test` address and the fixed dev code: check the provider docs.
- For the one spec that drives the real `<SignIn />` UI, call `await setupClerkTestingToken({ page })` before `page.goto('/sign-in')`.
- `clerk.signOut({ page })` exists for sign-out flows.
- Clerk dev sessions are short-lived. If a long run starts failing with redirects to sign-in, re-run the `setup` project rather than extending timeouts.
- Clerk rate-limits sign-in attempts; the template runs roles serially for this reason.

## Supabase Auth

Local stack (`supabase start`) or a non-production project. The admin API needs `SUPABASE_SERVICE_ROLE_KEY` in the test process only.

```ts
import { createClient } from '@supabase/supabase-js';

const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false },
});

await admin.auth.admin.createUser({ email, email_confirm: true });   // ignore "already registered"
const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
if (error) throw error;
// data.properties.action_link   full verify URL (redirects back to the app)
// data.properties.hashed_token  token hash for a confirm route
```

Which one to navigate to depends on how the app completes sign-in. Find it: `grep -rn "verifyOtp\|exchangeCodeForSession" app src`.

- App has a confirm route that calls `verifyOtp({ token_hash, type })` (the usual `@supabase/ssr` setup): `await page.goto('/auth/confirm?token_hash=' + data.properties.hashed_token + '&type=magiclink')`. Match the route path and the `type` value the route expects (`magiclink` or `email`, depending on version: check the provider docs).
- App reads tokens from the URL fragment (implicit flow, browser client with `detectSessionInUrl`): `await page.goto(data.properties.action_link)`. The redirect target must be in the project's allowed redirect URLs.
- App only has a PKCE callback (`exchangeCodeForSession`): an admin-generated link carries no code verifier, so it will not complete. Sign in through the real form with a password user created via `createUser({ email, password, email_confirm: true })` instead.

Then save `storageState`. `@supabase/ssr` stores the session in cookies (`sb-<ref>-auth-token`, possibly chunked); `storageState` captures them.

### One real-email spec with Mailpit

The local stack captures all outgoing mail in Mailpit (older CLI versions: Inbucket) on the port printed by `supabase status`, usually `http://127.0.0.1:54324`. One category-A spec must walk the true path: submit the email form, fetch the message, follow the link.

```ts
test('A1 new user signs up through the emailed link', async ({ page, request }) => {
  const email = `prodproof-test-${Date.now()}@example.com`;
  await page.goto('/login');
  await page.getByLabel(/email/i).fill(email);
  await page.getByRole('button', { name: /send|continue|sign/i }).click();

  const mail = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324';
  let link = '';
  await expect(async () => {
    const list = await (await request.get(`${mail}/api/v1/search?query=to:${email}`)).json();
    const id = list.messages[0].ID;
    const msg = await (await request.get(`${mail}/api/v1/message/${id}`)).json();
    link = msg.HTML.match(/href="([^"]+)"/)[1].replace(/&amp;/g, '&');
  }).toPass({ timeout: 15_000 });

  await page.goto(link);
  await expect(page).toHaveURL(/dashboard|onboarding/);
});
```

The Mailpit endpoints above are its v1 REST API; confirm against the running version (`/api/v1/messages` lists everything). Against a hosted non-production project there is no mail catcher: keep this spec local-only with `test.skip(!isLocal, 'needs local Mailpit')` and say so in the test results.

Also seed and test the unverified state: `createUser({ email, password, email_confirm: false })` and assert that user cannot reach private routes.

## NextAuth / Auth.js

Check the installed major version first (`next-auth` 4.x vs 5.x beta / `@auth/*`) and the session strategy (`session: { strategy: 'jwt' | 'database' }`; an adapter without an explicit strategy defaults to `database`).

### Credentials provider: sign in through the form

Works on every version and strategy that has a credentials provider.

```ts
await page.goto('/api/auth/signin');           // or the app's custom pages.signIn route
await page.getByLabel(/email/i).fill(email);
await page.getByLabel(/password/i).fill(password);
await page.getByRole('button', { name: /sign in/i }).click();
await page.waitForURL((u) => !/signin|login/.test(u.pathname));
await page.context().storageState({ path: 'e2e/.auth/userA.json' });
```

Seed the users directly in the database with the app's own hashing function (import it; do not reimplement).

### OAuth-only apps: seed the session

JWT strategy: mint the cookie the app would have set.

```ts
import { encode } from 'next-auth/jwt';

const secure = baseURL.startsWith('https://');
const base = 'authjs.session-token';            // v5. v4: 'next-auth.session-token'
const name = secure ? `__Secure-${base}` : base;
const value = await encode({
  token: { sub: userId, email, name: 'User A' },   // plus whatever the jwt/session callbacks read (role, plan…)
  secret: process.env.AUTH_SECRET!,                // v4: NEXTAUTH_SECRET
  salt: name,                                      // v5 requires salt = cookie name; v4 has no salt
});
await context.addCookies([{ name, value, url: baseURL, httpOnly: true, sameSite: 'Lax', secure }]);
```

- The cookie name differs between v4 and v5, gains a `__Secure-` prefix over https, and can be overridden in the `cookies` option. Read the auth config and check the installed version rather than assuming.
- `encode` parameters differ between versions; check the provider docs for the installed one.
- After adding the cookie, load a private route and assert it renders before saving `storageState`. If it bounces, the token shape does not match what the callbacks expect.

Database strategy: insert a row into the adapter's sessions table/collection (`sessionToken`, `userId`, `expires` in the future) and set the same cookie to the raw `sessionToken` value. Column names depend on the adapter: read its schema.

Never add a test-only credentials provider to production code paths to make this easier. If one is needed, it must be compiled out unless an explicit test env var is set and the app is not running in production, and that guard gets its own test.
