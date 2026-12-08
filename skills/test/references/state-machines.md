# Model-based tests for state machines

Read this when `.prodproof/state-machines.json` has at least one machine and you are about to write its test. One test file per machine: `tests/<name>.machine.test.ts` (or the repo's unit-test location), recorded in that machine's `tests` array.

## Idea

Hand-written tests cover the transitions someone thought of. A model-based test lets fast-check generate random sequences of events, applies each to a tiny in-memory model and to the real system, and asserts they agree after every step. It finds the sequences nobody thought of: an event arriving twice, a late `invoice.paid` after cancellation, `past_due` that still grants the paid plan. On failure fast-check shrinks to the shortest failing sequence; paste that sequence into the finding's `scenario`.

```bash
npm i -D fast-check
```

## From state-machines.json to commands

For a machine like:

```json
{ "name": "subscription", "entity": "profiles.plan",
  "states": ["none","active","past_due","canceled"],
  "transitions": [
    { "from": "none", "to": "active", "on": "checkout.session.completed" },
    { "from": "active", "to": "past_due", "on": "invoice.payment_failed" },
    { "from": "past_due", "to": "active", "on": "invoice.paid" },
    { "from": "active", "to": "canceled", "on": "customer.subscription.deleted" },
    { "from": "past_due", "to": "canceled", "on": "customer.subscription.deleted" } ],
  "illegal": [ { "from": "canceled", "to": "active", "why": "needs a new checkout" } ] }
```

- One command class per distinct `on` event.
- The model's `next(state, event)` is the transition table. Any `(state, event)` pair not in `transitions` must leave the state unchanged. That single rule covers every illegal transition, including the ones listed under `illegal`.
- Commands are allowed in every state (`check` returns `true`), so illegal attempts are generated too. Use `check` only to exclude sequences that are physically impossible, not ones that are merely forbidden.
- Add a `Replay` command (deliver the previous event again with the same event id) to cover idempotency.
- Assert the entitlement, not just the status column: what the user can actually do in each state (`past_due` and `canceled` must not have paid access unless the app map says there is a grace period).

## Full example

```ts
// tests/subscription.machine.test.ts
import { test, expect, beforeAll, afterAll } from 'vitest';
import fc from 'fast-check';
import { sendStripeEvent, readPlan, hasPaidAccess, resetUser, seedUser, cleanup } from './support/subscription-driver';

type State = 'none' | 'active' | 'past_due' | 'canceled';
type Event = 'checkout.session.completed' | 'invoice.payment_failed' | 'invoice.paid' | 'customer.subscription.deleted';

const TABLE: Record<State, Partial<Record<Event, State>>> = {
  none:     { 'checkout.session.completed': 'active' },
  active:   { 'invoice.payment_failed': 'past_due', 'customer.subscription.deleted': 'canceled' },
  past_due: { 'invoice.paid': 'active', 'customer.subscription.deleted': 'canceled' },
  canceled: {},                                    // canceled -> active is illegal: needs a new checkout
};
const next = (s: State, e: Event): State => TABLE[s][e] ?? s;
const PAID: Record<State, boolean> = { none: false, active: true, past_due: false, canceled: false };

type Model = { state: State; last?: { event: Event; id: string } };
type Real = { userId: string; seq: number };

class Deliver implements fc.AsyncCommand<Model, Real> {
  constructor(readonly event: Event) {}
  check = (_m: Readonly<Model>) => true;           // illegal transitions are attempted on purpose
  async run(m: Model, r: Real) {
    const id = `evt_prodproof_${r.userId}_${r.seq++}`;
    const legal = TABLE[m.state][this.event] !== undefined;
    const res = await sendStripeEvent(this.event, { id, userId: r.userId });
    // A webhook must acknowledge events it ignores; a 5xx makes Stripe retry forever.
    expect(res.status, `${this.event} in ${m.state} (${legal ? 'legal' : 'illegal'})`).toBeLessThan(300);
    m.state = next(m.state, this.event);
    m.last = { event: this.event, id };
    expect(await readPlan(r.userId), `plan after ${this.event}`).toBe(m.state);
    expect(await hasPaidAccess(r.userId), `paid access in ${m.state}`).toBe(PAID[m.state]);
  }
  toString = () => `Deliver(${this.event})`;
}

class Replay implements fc.AsyncCommand<Model, Real> {
  check = (m: Readonly<Model>) => m.last !== undefined;
  async run(m: Model, r: Real) {
    const res = await sendStripeEvent(m.last!.event, { id: m.last!.id, userId: r.userId });
    expect(res.status).toBeLessThan(300);
    // Same event id again: nothing may change.
    expect(await readPlan(r.userId), `plan after replay of ${m.last!.event}`).toBe(m.state);
  }
  toString = () => 'Replay(last event, same id)';
}

const commands = fc.commands(
  [
    fc.constantFrom<Event>('checkout.session.completed', 'invoice.payment_failed', 'invoice.paid', 'customer.subscription.deleted')
      .map((e) => new Deliver(e)),
    fc.constant(new Replay()),
  ],
  { maxCommands: 12 },
);

let userId: string;
beforeAll(async () => { userId = await seedUser('prodproof-test-machine@example.com'); });
afterAll(async () => { await cleanup(userId); });

test('P9 subscription machine: real system matches the model for any event sequence', async () => {
  await fc.assert(
    fc.asyncProperty(commands, async (cmds) => {
      await resetUser(userId);                     // back to state "none" before every sequence
      const setup = () => ({ model: { state: 'none' as State }, real: { userId, seq: Date.now() } });
      await fc.asyncModelRun(setup, cmds);
    }),
    { numRuns: 30 },                               // each run hits the app and DB; keep it small and deterministic
  );
}, 120_000);
```

Notes on the API: `fc.commands(arbitraries, { maxCommands })` generates the sequence; `fc.modelRun(setup, cmds)` is the synchronous runner, `fc.asyncModelRun` the async one (use it whenever the real system is an HTTP call or DB read); `setup` returns `{ model, real }`; each command has `check(model)`, `run(model, real)` and `toString()`. To reproduce a failure, pass the reported `seed` and `path` back to `fc.assert`.

Give the test a use-case id (here `P9`) that exists in `.prodproof/use-cases.json`, and add the file to both the use case's and the machine's `tests`.

## Driving the real system

Pick the lowest level that still exercises the app's real transition code, in this order:

1. **Signed fake events to the local webhook** (default for Stripe-driven machines). Build the event JSON, sign it with the local webhook secret, POST it to the webhook URL from the app map, then read the entity from the DB with the admin client. Signing: see `stripe-testing.md`.

   ```ts
   export async function sendStripeEvent(type: string, o: { id: string; userId: string }) {
     const payload = JSON.stringify({ id: o.id, object: 'event', type, created: Math.floor(Date.now() / 1000),
       data: { object: eventObjectFor(type, o.userId) } });
     const header = stripe.webhooks.generateTestHeaderString({ payload, secret: process.env.STRIPE_WEBHOOK_SECRET! });
     return fetch(`${process.env.BASE_URL}/api/webhooks/stripe`, {
       method: 'POST', headers: { 'stripe-signature': header, 'content-type': 'application/json' }, body: payload });
   }
   ```

   `eventObjectFor` must produce the fields the handler actually reads (customer id, `metadata.userId`, `client_reference_id`, subscription `status`, price id). Read the handler to find them.

2. **Handler re-fetches from Stripe.** If the handler ignores the payload and calls `stripe.subscriptions.retrieve`, a fake event cannot steer it. Either call the handler function directly with the Stripe client stubbed, or drive real test-mode objects with a test clock (`stripe-testing.md`) and use a hand-picked set of sequences instead of random ones.

3. **Non-Stripe machines** (onboarding, entity lifecycle, optimistic UI): drive through server actions or route handlers with the role's session, and read the DB after each command. For optimistic UI use Playwright with `page.route()` to fail the request and assert the UI rolls back.

`resetUser` must put the entity back in the initial state through the DB admin client and clear any processed-event table, otherwise sequences contaminate each other.

## When it goes red

- Model wrong (the app map shows the behaviour is intended, e.g. a documented grace period): fix the model and the JSON file. This is a test bug.
- App wrong: keep the test, copy the shrunk sequence, and file it:
  `node "${CLAUDE_PLUGIN_ROOT}/scripts/findings.mjs" add --from '{"surface":"payments","severity":"critical","title":"past_due keeps paid access","location":"app/api/webhooks/stripe/route.ts:41","scenario":"Deliver(checkout.session.completed), Deliver(invoice.payment_failed) -> plan stays active","evidence":[".prodproof/evidence/…/machine-run.txt"],"fix":"…","status":"candidate","useCase":"P9","class":"subscription-state-not-handled"}'`
- Never narrow the command list, lower `maxCommands`, or relax `PAID` to get green.
