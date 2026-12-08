// Copied from the prodproof templates to `e2e/auth.setup.ts`.
// Signs in each role once and saves the session to e2e/.auth/<role>.json.
// Specs pick a role with: test.use({ storageState: 'e2e/.auth/userA.json' })
//
// Three provider blocks follow. Keep the one that matches .prodproof/stack.json,
// DELETE the other two and the PRODPROOF_AUTH switch at the bottom.
import { test as setup, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

type Role = 'userA' | 'userB';

const ROLES: Record<Role, { email: string; password: string }> = {
  userA: {
    email: process.env.E2E_USER_A_EMAIL ?? 'prodproof-test-a@example.com',
    password: process.env.E2E_USER_A_PASSWORD ?? '',
  },
  userB: {
    email: process.env.E2E_USER_B_EMAIL ?? 'prodproof-test-b@example.com',
    password: process.env.E2E_USER_B_PASSWORD ?? '',
  },
};

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3000';
const statePath = (role: Role) => path.join('e2e', '.auth', `${role}.json`);
// A route only a signed-in user can see. Used to prove the saved session works.
const PRIVATE_ROUTE = process.env.E2E_PRIVATE_ROUTE ?? '/dashboard';

// ---- Safety guard: never sign in against production or with live keys -------------
function assertSafeTarget() {
  const host = new URL(BASE_URL).hostname;
  const allowed =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.vercel.app') || // preview deployments; a production alias must not be used here
    host === process.env.PRODPROOF_ALLOW_HOST;
  if (!allowed) throw new Error(`Refusing to run: BASE_URL host "${host}" is not local or a preview.`);

  const liveShaped: Array<[string, RegExp]> = [
    ['STRIPE_SECRET_KEY', /^(sk|rk)_live_/],
    ['NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY', /^pk_live_/],
    ['CLERK_SECRET_KEY', /^sk_live_/],
    ['NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY', /^pk_live_/],
    ['CLERK_PUBLISHABLE_KEY', /^pk_live_/],
  ];
  for (const [name, pattern] of liveShaped) {
    // Report the key by name only. Never print the value.
    if (pattern.test(process.env[name] ?? '')) throw new Error(`Refusing to run: ${name} is a live key.`);
  }
}

setup.beforeAll(() => {
  assertSafeTarget();
  fs.mkdirSync(path.join('e2e', '.auth'), { recursive: true });
});

async function saveAndVerify(page: Page, role: Role) {
  await page.goto(PRIVATE_ROUTE);
  // A redirect to a sign-in page means the session did not stick.
  await page.waitForLoadState('networkidle');
  expect(new URL(page.url()).pathname, `${role} session was not accepted`).not.toMatch(/sign-?in|log-?in/i);
  await page.context().storageState({ path: statePath(role) });
}

// ---- Block 1: Clerk (development instance only) -----------------------------------
// Needs: npm i -D @clerk/testing; CLERK_SECRET_KEY + publishable key of a dev instance;
// test users that exist in that instance with password sign-in enabled.
async function signInClerk(page: Page, role: Role) {
  const { clerk, clerkSetup } = await import('@clerk/testing/playwright');
  await clerkSetup(); // obtains a Testing Token so bot protection does not block the run
  await page.goto('/'); // clerk.signIn needs a page that has loaded Clerk
  await clerk.signIn({
    page,
    signInParams: { strategy: 'password', identifier: ROLES[role].email, password: ROLES[role].password },
  });
  // Other strategies (email_code with +clerk_test addresses, phone_code): check the provider docs.
  await saveAndVerify(page, role);
}

// ---- Block 2: Supabase Auth (local stack or a non-production project) -------------
// Needs: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (test process only, never the app bundle).
async function signInSupabase(page: Page, role: Role) {
  const { createClient } = await import('@supabase/supabase-js');
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const email = ROLES[role].email;

  // Idempotent: an "already registered" error is expected on re-runs.
  await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { tag: 'prodproof-test' } });

  const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  if (error) throw error;

  // Option A (apps using @supabase/ssr with a token-hash confirm route, the usual setup):
  const confirmPath = process.env.E2E_SUPABASE_CONFIRM_PATH ?? '/auth/confirm';
  await page.goto(`${confirmPath}?token_hash=${data.properties.hashed_token}&type=magiclink`);
  // The `type` the route passes to verifyOtp ('magiclink' or 'email') depends on the
  // supabase-js version: check the provider docs and the app's confirm route.
  //
  // Option B (apps that read the session from the URL fragment, implicit flow):
  //   await page.goto(data.properties.action_link);

  await saveAndVerify(page, role);
}

// ---- Block 3: NextAuth / Auth.js --------------------------------------------------
// Variant 3a (default): credentials provider through the real sign-in form.
// Variant 3b: seed a JWT session cookie (only when session strategy is "jwt").
async function signInNextAuth(page: Page, role: Role) {
  if (process.env.E2E_NEXTAUTH_MODE !== 'jwt') {
    await page.goto(process.env.E2E_SIGNIN_PATH ?? '/api/auth/signin');
    // Adjust the labels to the app's form.
    await page.getByLabel(/email/i).fill(ROLES[role].email);
    await page.getByLabel(/password/i).fill(ROLES[role].password);
    await page.getByRole('button', { name: /sign in|log in/i }).click();
    await page.waitForURL((url) => !/signin|login/i.test(url.pathname));
    return saveAndVerify(page, role);
  }

  const { encode } = await import('next-auth/jwt');
  const secure = BASE_URL.startsWith('https://');
  // Cookie name: v4 = "next-auth.session-token", Auth.js v5 = "authjs.session-token";
  // both get a "__Secure-" prefix over https. Check the installed version and any custom `cookies` config.
  const base = process.env.E2E_NEXTAUTH_COOKIE ?? 'authjs.session-token';
  const name = secure ? `__Secure-${base}` : base;
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET!;
  // `sub` must be the seeded user's id; add whatever the app's jwt/session callbacks read.
  const token = { sub: process.env[`E2E_${role === 'userA' ? 'USER_A' : 'USER_B'}_ID`], email: ROLES[role].email };
  // v5 requires `salt` (the cookie name); v4 ignores it. Check the provider docs for the installed version.
  const value = await (encode as any)({ token, secret, salt: name });
  await page.context().addCookies([
    { name, value, url: BASE_URL, httpOnly: true, sameSite: 'Lax', secure },
  ]);
  await saveAndVerify(page, role);
}

// ---- Provider switch (delete once only one block remains) -------------------------
const PROVIDERS = { clerk: signInClerk, supabase: signInSupabase, nextauth: signInNextAuth } as const;
const provider = process.env.PRODPROOF_AUTH as keyof typeof PROVIDERS | undefined;

// Clerk rate-limits sign-ins and the setup files are small: run roles one after another.
setup.describe.configure({ mode: 'serial' });

for (const role of Object.keys(ROLES) as Role[]) {
  setup(`authenticate ${role}`, async ({ page }) => {
    if (!provider || !PROVIDERS[provider]) {
      throw new Error('Set PRODPROOF_AUTH to clerk, supabase or nextauth.');
    }
    await PROVIDERS[provider](page, role);
  });
}
