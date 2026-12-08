# Edge cases, A-vs-B authorization, failure injection

Read this when you write the tests for a use case, after the harness is green. Apply the enumeration to every server action, route handler and form; apply the A-vs-B pattern to every user-scoped resource; apply failure injection to every journey that writes.

## The enumeration

For each input and each resource the code touches, write a test (or note why it does not apply) for:

| Case | What to try | What must hold |
|---|---|---|
| Zero / empty | empty string, empty list, no rows yet, `0` | clear validation error or an empty state; no crash, no row written |
| One | the single-item path | singular rendering, no off-by-one |
| Max | exactly the limit (length, count, plan quota, file size) | accepted |
| Max + 1 | one past the limit | rejected server-side with a 4xx; nothing written; plan limits enforced on the server, not only hidden in the UI |
| Unicode | emoji, combining marks, RTL (`مرحبا`), CJK, very long string without spaces, leading/trailing whitespace, `<script>` and `'; --` as plain text | stored and rendered verbatim (escaped), layout does not overflow |
| Other user | userB acts on userA's id | 404 or 403; A's row unchanged (see below) |
| Twice | same request two times, double-click submit, browser back + resubmit | one row, one charge, one email; second call is a no-op or a clear conflict |
| Ordering / concurrency | two requests in parallel (`Promise.all`), events out of order | no lost update, no duplicate, counters correct |
| Not found | well-formed id that does not exist, malformed id | 404, not a 500 |
| Invalid input | wrong type, missing field, extra field (`role: 'admin'`, `user_id` of someone else, `price`), negative numbers, huge numbers | 400/422; extra fields ignored, never trusted |
| Unauthenticated | no session | 401 or redirect to sign-in; nothing read, nothing written |
| Expired session | session cookie expired or user deleted | same as unauthenticated, no stale access |

Put the use-case id in every title. Several tests may share one id.

## Worked example: `createInvoice` server action

Use case `C3 user creates an invoice` (limit: title ≤ 120 chars, free plan ≤ 5 invoices).

Unit/integration level, calling the action with a mocked session helper (adapt to how the repo resolves the user):

```ts
import { describe, test, expect, vi, beforeEach } from 'vitest';
import { createInvoice } from '@/app/invoices/actions';
import { count, row, resetInvoices, ids } from '../e2e/support/db';
import { getUserId } from '@/lib/auth';                 // the repo's own "who is calling" helper

vi.mock('@/lib/auth');

const asUser = (id: string | null) => vi.mocked(getUserId).mockResolvedValue(id as any);

describe('createInvoice', () => {
  beforeEach(() => resetInvoices(ids.userA));

  test('C3 rejects an empty title and writes nothing', async () => {
    asUser(ids.userA);
    await expect(createInvoice({ title: '' })).resolves.toMatchObject({ error: expect.any(String) });
    expect(await count('invoices', { user_id: ids.userA })).toBe(0);
  });
  test('C3 accepts a 120-char title, rejects 121', async () => {
    asUser(ids.userA);
    expect((await createInvoice({ title: 'x'.repeat(120) })).error).toBeUndefined();
    expect((await createInvoice({ title: 'x'.repeat(121) })).error).toBeDefined();
    expect(await count('invoices', { user_id: ids.userA })).toBe(1);
  });
  test('C3 stores unicode verbatim', async () => {
    asUser(ids.userA);
    const title = 'Facture — 請求書 🧾 مرحبا <b>x</b>';
    const { id } = await createInvoice({ title });
    expect((await row('invoices', id)).title).toBe(title);
  });
  test('C3 ignores a client-supplied user_id', async () => {
    asUser(ids.userA);
    const { id } = await createInvoice({ title: 'a', user_id: ids.userB } as any);
    expect((await row('invoices', id)).user_id).toBe(ids.userA);
  });
  test('C3 sixth invoice on the free plan is rejected server-side', async () => {
    asUser(ids.userA);
    for (let i = 0; i < 5; i++) await createInvoice({ title: `n${i}` });
    expect((await createInvoice({ title: 'n5' })).error).toBeDefined();
    expect(await count('invoices', { user_id: ids.userA })).toBe(5);
  });
  test('C3 parallel creates cannot exceed the plan limit', async () => {
    asUser(ids.userA);
    await Promise.all(Array.from({ length: 8 }, (_, i) => createInvoice({ title: `p${i}` })));
    expect(await count('invoices', { user_id: ids.userA })).toBeLessThanOrEqual(5);
  });
  test('C3 unauthenticated call writes nothing', async () => {
    asUser(null);
    await expect(createInvoice({ title: 'a' })).rejects.toThrow();      // or returns an auth error: match the repo's convention
    expect(await count('invoices', {})).toBe(0);
  });
});
```

If the action cannot be imported in a test (framework-only APIs such as `cookies()`), test the same cases over HTTP with Playwright's `request` fixture or through the form.

## A-vs-B authorization

For every user-scoped route, route handler and server action in the app map, prove userB cannot read, change or delete userA's resource. Use ids from the seed (`e2e/.auth/seed.json`). Test both the UI path and direct HTTP: the UI hiding a button is not authorization.

```ts
import { test, expect } from '@playwright/test';
import { row } from './support/db';
import seed from './.auth/seed.json';

test.describe('as userB against userA rows', () => {
  test.use({ storageState: 'e2e/.auth/userB.json' });

  test("D2 user B cannot open user A's invoice page", async ({ page }) => {
    const res = await page.goto(`/invoices/${seed.userA.invoiceId}`);
    expect([403, 404]).toContain(res!.status());          // or a redirect: then assert the final URL
    await expect(page.getByText(seed.userA.invoiceTitle)).toHaveCount(0);
  });

  test("D2 user B cannot read user A's invoice over the API", async ({ request }) => {
    const res = await request.get(`/api/invoices/${seed.userA.invoiceId}`);   // request shares the storageState
    expect([403, 404]).toContain(res.status());
    expect(await res.text()).not.toContain(seed.userA.invoiceTitle);
  });

  test("D3 user B cannot update or delete user A's invoice", async ({ request }) => {
    const before = await row('invoices', seed.userA.invoiceId);
    const patch = await request.patch(`/api/invoices/${seed.userA.invoiceId}`, { data: { title: 'owned' } });
    const del = await request.delete(`/api/invoices/${seed.userA.invoiceId}`);
    expect([403, 404]).toContain(patch.status());
    expect([403, 404]).toContain(del.status());
    expect(await row('invoices', seed.userA.invoiceId)).toEqual(before);      // DB unchanged is the real assertion
  });

  test("D4 user B's list contains only user B's rows", async ({ request }) => {
    const list = await (await request.get('/api/invoices')).json();
    expect(list.every((i: any) => i.user_id === seed.userB.id)).toBe(true);
    expect(list.length).toBeGreaterThan(0);               // guards against "empty list passes"
  });
});
```

- Add the same checks with an anonymous context (`storageState: { cookies: [], origins: [] }`): expect 401 or a redirect, and DB unchanged.
- Server actions have no stable URL. Trigger them from userB's page with the id swapped (edit the hidden input or call the bound action through the form), or test the action function directly with the session mocked as userB.
- Also try parameter variants: id in query string, in the JSON body, in a nested object, and list endpoints with `?user_id=<A>`.
- A 200 with A's data, or any change to A's row, is an app bug: keep the test red and file a `candidate` finding with `useCase` set, saving the response under `.prodproof/evidence/`.

## Failure injection

For each journey that writes, make the dependency fail and assert (1) the UI recovers and tells the user, (2) the DB holds no half-write, (3) retrying works.

`page.route()` only intercepts requests made by the browser. For calls made on the server (server actions calling Supabase/Stripe), intercept the browser's request to the app itself, or point the server's SDK at a stub via env, or use MSW in the unit runner.

```ts
test('E2 save failure shows an error, keeps the form, writes nothing', async ({ page }) => {
  await page.goto('/invoices/new');
  await page.getByLabel('Title').fill('Injected failure');

  // 1. Dependency returns 500.
  await page.route('**/rest/v1/invoices*', (r) => r.fulfill({ status: 500, body: '{"message":"boom"}' }));
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByLabel('Title')).toHaveValue('Injected failure');     // input not lost
  expect(await count('invoices', { title: 'Injected failure' })).toBe(0);

  // 2. Recovery: remove the fault, retry, exactly one row.
  await page.unroute('**/rest/v1/invoices*');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page).toHaveURL(/\/invoices\/[\w-]+$/);
  expect(await count('invoices', { title: 'Injected failure' })).toBe(1);
});
```

Other faults to rotate through:

```ts
await page.route(url, (r) => r.abort('failed'));                      // network drop
await page.route(url, async (r) => { await new Promise((s) => setTimeout(s, 15_000)); await r.continue(); });  // timeout
await page.route(url, (r) => r.fulfill({ status: 429, body: '{}' })); // rate limited
await context.setOffline(true);                                       // offline
```

What counts as a pass: a visible error (not a blank screen or infinite spinner), the submit control re-enabled, no unhandled console error, no duplicate or partial rows (parent written without children, payment recorded without entitlement). Multi-step writes that leave partial state are an app bug; file a finding, do not relax the count assertion.
