# Stripe testing

Read this when `.prodproof/stack.json` lists Stripe under payments and you are writing category-P tests or driving the subscription state machine.

Everything here is test mode only. Card numbers, payment-method tokens and event names below are the commonly documented ones; confirm against the current Stripe docs before relying on a specific one.

## Guard first

Every test file or helper that creates a Stripe client asserts the key mode before the first call. Refer to keys by name; never print them.

```ts
import Stripe from 'stripe';

const key = process.env.STRIPE_SECRET_KEY ?? '';
if (!key.startsWith('sk_test_') && !key.startsWith('rk_test_')) {
  throw new Error('STRIPE_SECRET_KEY is not a test-mode key. Refusing to run Stripe tests.');
}
export const stripe = new Stripe(key);
```

Add one committed test that asserts the same thing, so CI can never run billing tests with a live key.

## Test cards

| Number | Behaviour |
|---|---|
| `4242 4242 4242 4242` | succeeds |
| `4000 0000 0000 0002` | generic decline |
| `4000 0000 0000 9995` | declined, insufficient funds |
| `4000 0025 0000 3155` | requires 3D Secure authentication |
| `4000 0000 0000 0341` | attaches fine, fails when charged later (renewal failure) |

Any future expiry, any CVC, any postal code. Server-side, use payment-method tokens instead of numbers: `pm_card_visa`, `pm_card_chargeDeclined`, `pm_card_chargeCustomerFail`.

Driving hosted Checkout in Playwright is slow and Stripe may change its markup. Do it in one journey spec (fill card `4242…`, submit, land on the success URL, then assert the DB entitlement appears after the webhook, not merely that the success page rendered). Test everything else below the browser.

## Forwarding real test events: `stripe listen` and `stripe trigger`

```bash
stripe listen --forward-to localhost:3000/api/webhooks/stripe   # prints a whsec_… signing secret for this session
stripe trigger checkout.session.completed
stripe trigger invoice.payment_failed
stripe trigger customer.subscription.deleted
```

- Put the secret printed by `stripe listen` in the local env file as `STRIPE_WEBHOOK_SECRET` (or the name the app uses) and restart the app. It is different from the dashboard endpoint's secret.
- `stripe trigger` creates fresh fixture objects (a new customer each time). They will not match a seeded user unless the handler can map them, so use `trigger` to prove "the handler accepts and processes a real event shape without a 5xx", and use signed fake events or test clocks for assertions about a specific user.
- Flags such as `--override` and `--add` let you set fields (for example `client_reference_id` or metadata); check `stripe trigger --help` for the installed CLI version.
- The CLI needs `stripe login` or `STRIPE_API_KEY` (test key). If the CLI is absent, skip this section and note it in the test results; signed fake events need no CLI.

## Signed fake events (fast, deterministic, no network to Stripe)

Build the payload yourself, sign it with the local webhook secret, POST it to the app.

```ts
export async function postEvent(type: string, object: Record<string, unknown>, id = `evt_prodproof_${Date.now()}`) {
  const payload = JSON.stringify({
    id, object: 'event', api_version: '2024-06-20', type,
    created: Math.floor(Date.now() / 1000), livemode: false, data: { object },
  });
  const header = stripe.webhooks.generateTestHeaderString({
    payload, secret: process.env.STRIPE_WEBHOOK_SECRET!,
  });
  return fetch(`${process.env.BASE_URL ?? 'http://localhost:3000'}/api/webhooks/stripe`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': header },
    body: payload,                       // send the exact string that was signed
  });
}
```

Without stripe-node, sign manually. The header is `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<payload>" keyed with the whsec secret>`:

```ts
import crypto from 'node:crypto';
const t = Math.floor(Date.now() / 1000);
const v1 = crypto.createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex');
const header = `t=${t},v1=${v1}`;
```

Tests every webhook needs (ids from `.prodproof/use-cases.json`):

```ts
test('P2 webhook rejects an unsigned event', async () => {
  const res = await fetch(url, { method: 'POST', body: '{"type":"checkout.session.completed"}' });
  expect(res.status).toBeGreaterThanOrEqual(400);
  expect(res.status).toBeLessThan(500);
});
test('P2 webhook rejects a bad signature and a stale timestamp', async () => { /* v1 of zeros; t = now - 3600 */ });
test('P3 same event id delivered twice grants once', async () => {
  const obj = checkoutSessionFor(seed.userA);
  expect((await postEvent('checkout.session.completed', obj, 'evt_prodproof_dup')).status).toBe(200);
  expect((await postEvent('checkout.session.completed', obj, 'evt_prodproof_dup')).status).toBe(200);
  expect(await count('subscriptions', { user_id: seed.userA.id })).toBe(1);      // or credits granted once
});
test('P4 invoice.payment_failed removes paid access', async () => { /* post event, read plan/entitlement from DB */ });
test('P5 event for user A cannot change user B', async () => { /* customer of A in payload, assert B's row unchanged */ });
test('P6 checkout rejects a client-supplied price', async ({ request }) => {
  const res = await request.post('/api/checkout', { data: { priceId: 'price_not_in_allowlist', amount: 1 } });
  expect(res.status()).toBeGreaterThanOrEqual(400);
});
```

Shape the `data.object` from what the handler reads (customer id, `client_reference_id`, `metadata`, `status`, `items.data[0].price.id`). If the handler re-fetches the object from Stripe by id, a fake id will 404 there: create the real test-mode object first and use its id, or use a test clock.

## Test clocks: the full subscription lifecycle

A test clock lets a test-mode subscription live through trial end, renewal, failed payment, retries and cancellation in seconds. Run it with `stripe listen` forwarding to the local webhook so the app receives the real events, and assert the app's DB entitlement after every step.

```ts
const clock = await stripe.testHelpers.testClocks.create({ frozen_time: Math.floor(Date.now() / 1000) });

const customer = await stripe.customers.create({
  test_clock: clock.id, email: seed.userA.email,
  payment_method: 'pm_card_visa', invoice_settings: { default_payment_method: 'pm_card_visa' },
  metadata: { userId: seed.userA.id, tag: 'prodproof-test' },
});
// Link the customer to the user the way the app does (its customers table / profile column).

const sub = await stripe.subscriptions.create({ customer: customer.id, items: [{ price: process.env.STRIPE_PRICE_ID! }] });
await expectPlan(seed.userA.id, 'active');                    // polls the DB until the webhook lands

// Make the next renewal fail, then advance one period.
const failing = await stripe.paymentMethods.attach('pm_card_chargeCustomerFail', { customer: customer.id });
await stripe.customers.update(customer.id, { invoice_settings: { default_payment_method: failing.id } });
await advance(clock.id, sub.current_period_end + 3600);
await expectPlan(seed.userA.id, 'past_due');
expect(await hasPaidAccess(seed.userA.id)).toBe(false);

// Recover or cancel, asserting after each: pay the open invoice -> active; subscriptions.cancel -> canceled.

async function advance(id: string, to: number) {
  await stripe.testHelpers.testClocks.advance(id, { frozen_time: to });
  await expect.poll(async () => (await stripe.testHelpers.testClocks.retrieve(id)).status, { timeout: 60_000 }).toBe('ready');
}
```

- Advancing is asynchronous: wait for the clock status `ready`, then poll the app's DB (webhook delivery lags).
- `current_period_end` has moved between the subscription and its items across API versions; read it from wherever the installed API version puts it (check the provider docs).
- Whether a failed renewal lands in `past_due`, `unpaid` or `canceled`, and after how many retries, depends on the account's billing settings. Record what you observed in `.prodproof/app-map.md` under "Live facts checked".
- Cover every state in `.prodproof/state-machines.json`: `incomplete` (create with `payment_behavior: 'default_incomplete'` and do not confirm), `incomplete_expired` (advance past 23 hours), `active`, `past_due`, `unpaid`/`canceled`, and cancel-at-period-end (still paid until the period ends, not after).
- Test clocks have limits on customers and advance distance per clock; check the provider docs if an advance is rejected.

## Cleanup

```ts
await stripe.testHelpers.testClocks.del(clock.id);     // also deletes the customers and subscriptions on that clock
```

- Delete clocks in `afterAll`, even on failure. Customers created outside a clock: tag with `metadata.tag = 'prodproof-test'` and delete in teardown via `stripe.customers.search` or a stored id list.
- Stripe deletions are test-mode only and only for objects the tests created. Never delete or modify products, prices or webhook endpoints that already existed.
- Remove the DB rows the webhook created (subscriptions, processed-event ids) in teardown so re-runs start clean.

## When a billing test is red

Paid access without payment, a grant from the success URL alone, an unsigned event accepted, double grants, or `past_due` keeping the paid plan are app bugs. Keep the test red, save the request/response under `.prodproof/evidence/`, and file:

`node "${CLAUDE_PLUGIN_ROOT}/scripts/findings.mjs" add --from '{"surface":"payments","severity":"critical","title":"…","location":"app/api/webhooks/stripe/route.ts:18","scenario":"…","evidence":[".prodproof/evidence/…"],"fix":"…","status":"candidate","useCase":"P3"}'`
