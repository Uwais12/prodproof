# Stripe payments audit

Read this when `.prodproof/stack.json` reports Stripe. Test mode only: confirm `STRIPE_SECRET_KEY` is a test key with `node "${CLAUDE_PLUGIN_ROOT}/scripts/verify-keys.mjs" --live --json` before any probe. Stop if it is not.

Setup: the app runs at `baseUrl` from `.prodproof/target.json`. Forward events with `stripe listen --forward-to "$BASE_URL/api/stripe/webhook"` (use the app's real webhook path) and put the `whsec_…` it prints in the local env as the webhook secret. After every step assert the entitlement in the database (plan/status column from `.prodproof/state-machines.json`), not only the HTTP status. Findings use `surface: "payments"`.

## 1. Webhook verifies the signature on the raw body

**Why:** An unverified webhook lets anyone POST `checkout.session.completed` and grant themselves a plan. Parsing JSON before verifying breaks verification, which tempts people to remove it.
**Probe:**
```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/probe-webhook.mjs" --url "$BASE_URL/api/stripe/webhook" --json
node "${CLAUDE_PLUGIN_ROOT}/scripts/probe-webhook.mjs" --url "$BASE_URL/api/stripe/webhook" --secret "$STRIPE_WEBHOOK_SECRET" --json
```
Unsigned, bad signature and stale timestamp must each return 4xx; with `--secret` a valid event returns 2xx. Also read the handler: it must call `constructEvent` with the unparsed body. Check the secret is not hardcoded, in docs, or in git history.
**Fix:**
```ts
export async function POST(req: Request) {
  const body = await req.text();
  const sig = req.headers.get("stripe-signature");
  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(body, sig!, process.env.STRIPE_WEBHOOK_SECRET!);
  } catch {
    return new Response("bad signature", { status: 400 });
  }
  // handle event
}
```
**Class:** `webhook-unverified`

## 2. Idempotent on `event.id`

**Why:** Stripe retries and can deliver the same event more than once. Non-idempotent handlers double-grant credits or send duplicate emails.
**Probe:** Sign one event and POST it twice with the same `id` (recipe in the test skill's `stripe-testing.md`); both must be 2xx. Then check the DB: credits incremented once, one order row. Also `stripe events resend <evt_id>` for a real test event.
**Fix:** Record the id under a unique constraint in the same transaction as the effect:
```ts
const { error } = await db.from("stripe_events").insert({ id: event.id });
if (error?.code === "23505") return new Response("duplicate", { status: 200 });
```
Prefer state-setting writes (`plan = 'pro'`) over increments.
**Class:** `webhook-not-idempotent`

## 3. Out-of-order events

**Why:** Delivery order is not guaranteed. A late `customer.subscription.updated` (active) arriving after `deleted` re-grants access.
**Probe:** Sign and send events in the wrong order (script from the test references), e.g. `customer.subscription.deleted` then an older `customer.subscription.updated` with status `active`. Assert the DB ends in the state Stripe holds.
**Fix:** On any subscription event, fetch the current object (`stripe.subscriptions.retrieve(id)`) and write that, or compare `event.created` against a stored timestamp and ignore older events.
**Class:** `webhook-out-of-order`

## 4. Price and quantity come from the server

**Why:** A checkout route that accepts `priceId`, `amount` or `unit_amount` from the client lets the user pay less or buy a plan priced for another tier.
**Probe:** Replay the checkout request as userA with a tampered body:
```bash
curl -s -i -X POST "$BASE_URL/api/checkout" -H "Cookie: $USERA_COOKIE" -H "Content-Type: application/json" \
  -d '{"priceId":"price_<a cheaper or unrelated test price>","amount":1,"quantity":-1}'
```
A session URL in the response is a finding. Also tamper `success_url`/`cancel_url` if the client supplies them (open redirect), and `mode`.
**Fix:**
```ts
const PRICES = { pro: process.env.STRIPE_PRICE_PRO!, team: process.env.STRIPE_PRICE_TEAM! } as const;
const plan = z.enum(["pro", "team"]).parse(body.plan);
line_items: [{ price: PRICES[plan], quantity: 1 }]
```
**Class:** `client-price-tampering`

## 5. Grant on webhook, not on the success URL

**Why:** `success_url` is just a page. Anyone can open `/success?session_id=…` or `/success?plan=pro`.
**Probe:** As userB (no purchase) visit the success route directly, with no session id, a made-up one, and userA's real test session id. Check the DB for any plan change. Read the success page/handler for writes.
**Fix:** The success page only reads. Entitlement is written by the webhook (`checkout.session.completed`, subscription events). If the page must confirm, retrieve the session server-side and require `payment_status === "paid"` and that it belongs to the signed-in user.
**Class:** `grant-on-success-url`

## 6. Customer is bound to the user

**Why:** Looking up the Stripe customer by email, or trusting a client-sent `customerId`/`userId`, lets someone type a victim's email and attach to their customer, or redirect a grant to their own account.
**Probe:** `grep -rnE "customers\.(list|search)|customer_email|client_reference_id|metadata" app src lib`. As userB: start checkout/portal with userA's email or customer id in the request; change email to userA's (if unverified email change is allowed) and open the portal. Confirm the webhook maps the event to a user via a server-set value.
**Fix:** Store `stripe_customer_id` on the user row when the customer is created server-side; pass `customer: user.stripe_customer_id` and `client_reference_id: user.id`; in the webhook resolve the user by stored customer id, never by email. Portal sessions use the stored id only.
**Class:** `stripe-customer-hijack`

## 7. Every subscription state maps to the right entitlement

**Why:** Code that checks `status !== "canceled"` or only handles `active` leaves `past_due`, `unpaid`, `incomplete`, `incomplete_expired` and `paused` users on the paid plan, or locks out trialing users.
**Probe:** Find the entitlement check (`grep -rnE "past_due|status ===|isPro|plan ===" app src lib`). Drive the real lifecycle with a test clock and assert the DB after each step:
```bash
stripe test_helpers test_clocks create --frozen-time "$(date +%s)" --name prodproof-test
stripe customers create --test-clock <clock_id> --email userA+clock@example.com
# attach pm_card_visa, create the subscription (or go through checkout with this customer), assert: active
# swap default payment method to one that fails on renewal (see Stripe test cards docs), then:
stripe test_helpers test_clocks advance <clock_id> --frozen-time <period end + 1 day>
# assert: invoice.payment_failed received, status past_due, entitlement per the product's rule
# advance past the retry schedule; assert final state (canceled or unpaid per account settings) revokes access
stripe test_helpers test_clocks delete <clock_id>
```
Subcommand and flag names vary by CLI version; confirm with `stripe test_helpers test_clocks --help`. Cover: first payment fails (`incomplete` then `incomplete_expired`), 3DS abandoned, trial end without a card, cancel at period end (access until the end, not after), immediate cancel, upgrade/downgrade, refund/dispute if the product grants one-off goods.
**Fix:** One function maps Stripe status to entitlement, used everywhere:
```ts
const PAID = new Set(["active", "trialing"]);
export const hasAccess = (s: string | null) => !!s && PAID.has(s);
```
Decide and document the `past_due` grace rule explicitly.
**Class:** `subscription-state-unhandled` (e.g. past_due stays paid)

## 8. Required events are handled

**Why:** Missing handlers mean silent drift: no `invoice.payment_failed` means no dunning; no `customer.subscription.deleted` means access forever.
**Probe:** List the handled `event.type` cases. Fire the rest and watch the result:
```bash
for e in checkout.session.completed customer.subscription.updated customer.subscription.deleted invoice.paid invoice.payment_failed; do stripe trigger "$e"; done
```
`stripe trigger` creates its own fixture customer, so it tests that the handler does not crash on unknown customers (must return 2xx without writing); use the test clock for entitlement assertions. Unknown event types must return 2xx.
**Fix:** Handle at least checkout completion, subscription created/updated/deleted, `invoice.paid`, `invoice.payment_failed`; default branch returns 200.
**Class:** `webhook-event-unhandled`

## 9. Handler failures surface as non-2xx, and fast

**Why:** Catching every error and returning 200 loses events; long work inside the handler times out and triggers retries.
**Probe:** Make the DB write fail (stop local DB or point at a bad table in a test env) and send a signed event: expect 5xx so Stripe retries. Check `maxDuration` and that slow work (emails, provisioning) does not block the response beyond the platform limit.
**Class:** `webhook-swallows-errors`

## 10. Portal cancel and plan change actually revoke

**Why:** Portal changes arrive only via webhooks.
**Probe:** As userA with an active test subscription open the billing portal, cancel immediately (or cancel then advance the test clock past period end). Assert DB entitlement revoked and the gated route returns the free experience. Confirm the portal route requires a session and ignores client-sent customer ids (check 6).
**Class:** `portal-cancel-not-revoked`

## 11. Server-side enforcement of plan limits

**Why:** Hiding a button is not a limit.
**Probe:** As a free userA call the paid server action/route directly; exceed each limit in the app map's "Plans & limits" by one (max+1) via direct requests, including in parallel.
**Fix:** Check entitlement and count inside the server action, atomically with the write.
**Class:** `plan-limit-client-only`

## 12. Keys, modes and reconciliation

**Why:** Live keys in dev, secret keys in the bundle, a restricted key not used; webhook outages leave DB and Stripe out of sync.
**Probe:** `verify-keys.mjs` (blocks live keys and `NEXT_PUBLIC_` secrets), `scan-bundle.mjs`. `env -u STRIPE_SECRET_KEY npm run build` must pass (client created lazily, not at module top). Ask whether a daily reconcile job exists (list subscriptions, compare to DB).
**Fix:** Lazy `getStripe()`; a cron that reconciles; production webhook endpoint and live keys are `MANUAL:` steps.
**Class:** `sdk-client-at-module-top` / `no-billing-reconcile` (minor to important)

## Report

Under `tried` for the `payments` surface in `.prodproof/audit-coverage.json` list each check, the lifecycle states reached with the test clock, and events triggered. Delete test clocks and customers you created.
