# Test harness

Read this when you start the test phase, before writing any use-case test. The harness is a walking skeleton: config, sign-in per role, seed, teardown, one green smoke spec. Nothing else gets written until that is green.

## 1. Choose runners

Read `.prodproof/stack.json` (`testRunners`, `packageManager`) and the repo's `package.json`.

- The repo already has a unit runner (vitest or jest): use it, its config, its file naming.
- The repo already has Playwright: extend its config; add the `setup` project and the 390/1280 projects if missing. Do not create a second config.
- Nothing present: install vitest for unit/integration and `@playwright/test` for E2E.

Use the repo's package manager (examples use npm):

```bash
npm i -D @playwright/test @axe-core/playwright fast-check
npm i -D vitest                 # only if no unit runner exists
npx playwright install chromium
```

Add scripts if absent: `"test:e2e": "playwright test"`, `"test": "vitest run"`.

## 2. Copy the templates

```bash
cp "${CLAUDE_PLUGIN_ROOT}/templates/playwright/playwright.config.ts" ./playwright.config.ts
mkdir -p e2e/support e2e/.auth
cp "${CLAUDE_PLUGIN_ROOT}/templates/playwright/auth.setup.ts" e2e/auth.setup.ts
cp "${CLAUDE_PLUGIN_ROOT}/templates/playwright/ui-invariants.spec.ts" e2e/ui-invariants.spec.ts
printf '\ne2e/.auth/\ntest-results/\nplaywright-report/\n' >> .gitignore
```

What the config gives you:

- `testDir: 'e2e'`, `baseURL` from `BASE_URL` (default `http://localhost:3000`).
- Loads the env file named by `PRODPROOF_ENV_FILE` (default `.env.local`) with `process.loadEnvFile`. Set it to the `envFile` in `.prodproof/target.json`.
- `webServer` runs `PRODPROOF_START` (default `npm run dev`; use `start` from `target.json`) and reuses a running server outside CI. It is skipped when `BASE_URL` is not local.
- Projects: `setup` (runs `auth.setup.ts`), then `desktop` (1280x800) and `mobile` (390x844), both depending on `setup`.
- `trace: 'retain-on-failure'`, screenshots on failure, reporters `list` + JSON at `test-results/results.json` + HTML (never opens).
- `forbidOnly` and 1 retry in CI; 0 retries locally.
- A commented `globalTeardown` line: uncomment after writing `e2e/support/teardown.ts`.

## 3. Layout

```
playwright.config.ts
e2e/
  auth.setup.ts              # signs in userA and userB -> e2e/.auth/<role>.json (git-ignored)
  smoke.spec.ts
  ui-invariants.spec.ts
  <ID>-<slug>.spec.ts        # one or more per use case, id in the test title
  support/
    seed.ts                  # users + rows, all tagged prodproof-test
    teardown.ts              # deletes everything tagged prodproof-test
    db.ts                    # read-only helpers for DB-state assertions
tests/                       # unit, integration, *.machine.test.ts (or the repo's own location)
```

## 4. Seed: two users and foreign rows

Every user-scoped table or collection needs, before any test runs:

- at least two rows owned by `userB` (the foreign rows `userA` must never see or change),
- at least one row owned by `userA` (so "A sees only A's" is distinguishable from "A sees nothing").

Tag everything `prodproof-test` (a `tag`/metadata column if one exists, otherwise a recognisable prefix in a text column such as `title: 'prodproof-test invoice B1'`) so teardown can find it. Seeding must be idempotent: upsert on a stable key.

Seed in a `setup` test in `auth.setup.ts` (before sign-in) or in a `globalSetup` file. Export the seeded ids (write `e2e/.auth/seed.json`) so specs can reference `userB`'s row ids.

### Supabase (local stack or non-production project only)

```ts
// e2e/support/seed.ts
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
if (!/localhost|127\.0\.0\.1/.test(url) && !process.env.PRODPROOF_ALLOW_REMOTE_SEED) {
  throw new Error('Refusing to seed a non-local Supabase project.');
}
// Service role bypasses RLS: test process only, never imported by app code.
export const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false },
});

export async function ensureUser(email: string) {
  const { data, error } = await admin.auth.admin.createUser({
    email, email_confirm: true, user_metadata: { tag: 'prodproof-test' },
  });
  if (data?.user) return data.user.id;
  // Already exists: look the id up. listUsers is paginated; check the provider docs for filters.
  const { data: list } = await admin.auth.admin.listUsers();
  const found = list.users.find((u) => u.email === email);
  if (!found) throw error;
  return found.id;
}

export async function seedInvoices(userA: string, userB: string) {
  const rows = [
    { id: '00000000-0000-4000-8000-0000000000a1', user_id: userA, title: 'prodproof-test invoice A1' },
    { id: '00000000-0000-4000-8000-0000000000b1', user_id: userB, title: 'prodproof-test invoice B1' },
    { id: '00000000-0000-4000-8000-0000000000b2', user_id: userB, title: 'prodproof-test invoice B2' },
  ];
  const { error } = await admin.from('invoices').upsert(rows);
  if (error) throw error;
  return rows;
}
```

Teardown: delete rows whose marker matches, then `admin.auth.admin.deleteUser(id)` for both users. On the local stack `supabase db reset` is an acceptable alternative; never run it against a linked remote project.

### MongoDB

Prefer `mongodb-memory-server` (start it in `globalSetup`, export its URI as `MONGODB_URI` before the app boots) or a throwaway database name such as `<app>_prodproof_test` on a non-production cluster. Refuse to seed if the database name does not contain `test`.

```ts
import { MongoClient, ObjectId } from 'mongodb';

export async function seed(uri: string, dbName: string, userA: string, userB: string) {
  if (!/test/.test(dbName)) throw new Error('Refusing to seed a database not named *test*.');
  const client = await MongoClient.connect(uri);
  const invoices = client.db(dbName).collection('invoices');
  await invoices.deleteMany({ tag: 'prodproof-test' });
  await invoices.insertMany([
    { _id: new ObjectId(), userId: userA, title: 'A1', tag: 'prodproof-test' },
    { _id: new ObjectId(), userId: userB, title: 'B1', tag: 'prodproof-test' },
    { _id: new ObjectId(), userId: userB, title: 'B2', tag: 'prodproof-test' },
  ]);
  await client.close();
}
```

Match the app's real owner field and id type (string vs `ObjectId`); read them from the Data model table in `.prodproof/app-map.md`.

## 5. Assert DB state, not only UI

A UI that says "Saved" proves nothing. Every test that writes must read the row back with the admin client, and every test that must not write must prove nothing changed.

```ts
// e2e/support/db.ts
import { admin } from './seed';

export async function row<T = any>(table: string, id: string): Promise<T | null> {
  const { data, error } = await admin.from(table).select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data as T | null;
}
export async function count(table: string, match: Record<string, unknown>) {
  const { count, error } = await admin.from(table).select('*', { count: 'exact', head: true }).match(match);
  if (error) throw error;
  return count ?? 0;
}
```

Pattern for a forbidden action: snapshot the row, attempt the action as the wrong user, `expect(await row(...)).toEqual(before)`.

## 6. Smoke spec

```ts
// e2e/smoke.spec.ts
import { test, expect } from '@playwright/test';

test('C0 home page loads for an anonymous visitor', async ({ page }) => {
  const res = await page.goto('/');
  expect(res?.status()).toBeLessThan(400);
  await expect(page.locator('h1')).toBeVisible();
});

test.describe('signed in', () => {
  test.use({ storageState: 'e2e/.auth/userA.json' });
  test('A0 saved session reaches a private route', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/dashboard/);
  });
});
```

Use real ids from `.prodproof/use-cases.json` in place of `C0`/`A0`. Run `npx playwright test e2e/smoke.spec.ts` and get it green before generating anything else. Sign-in details per provider: `auth-recipes.md`.

## 7. Running and recording results

Run the unit runner and Playwright, then write `.prodproof/test-results.json`:

```json
{ "command": "npm test && npx playwright test", "exitCode": 1, "failing": ["D2", "P4"] }
```

`failing` holds use-case ids, taken from the id prefix in the titles of failed tests (`test-results/results.json` lists them). Every id in `failing` must be referenced by a finding's `useCase`.

## 8. Red tests and flakes

- Test bug (wrong selector, bad seed, race in the test): fix the test. Never weaken or delete the assertion.
- App bug: keep the test red and file it:
  `node "${CLAUDE_PLUGIN_ROOT}/scripts/findings.mjs" add --from '{"surface":"auth","severity":"important","title":"…","location":"app/…:12","scenario":"…","evidence":[".prodproof/evidence/…"],"fix":"…","status":"candidate","useCase":"D2"}'`
- Flaky (passes and fails with no code change, three runs): first remove the cause (wait on a locator or response, not a timeout). If it cannot be fixed now, quarantine with `test.fixme(true, 'F-012 flaky: <reason>')` and file that finding. Never use a bare `test.skip` and never raise retries to hide it.
