# Hunting implicit state machines

Read this when you write `.prodproof/state-machines.json`: the app rarely declares its state machines, so you find them from columns, flags and write sites.

A state machine exists wherever a value limits what may happen next. Vibe-coded apps have several and name none. Find the states, find every place they change, then write down the transitions that must never happen. The illegal list is the valuable part: it becomes the model-based tests.

Commands run from the app root.

```bash
EX='--exclude-dir=node_modules --exclude-dir=.next --exclude-dir=.git'
SRC='--include=*.ts --include=*.tsx --include=*.js --include=*.jsx'
```

## Where state hides

### 1. Status and enum columns

```bash
grep -rniE 'create type .* as enum|check \(.* in \(' supabase/ prisma/ drizzle/ 2>/dev/null
grep -rniE '\b(status|state|stage|phase|plan|tier|role|kind)\b' supabase/migrations prisma/schema.prisma 2>/dev/null
grep -rnE $EX $SRC 'enum:|z\.enum\(|pgEnum\(' .
grep -rnE $EX $SRC "(status|state|stage|plan)['\"]? ?(===|!==|==|:) ?['\"][a-z_]+['\"]" .
```

A text column compared against string literals in code is an enum the database does not enforce. Collect every literal that is written and every literal that is read. A literal that is read but never written (or the reverse) is a finding candidate.

### 2. Boolean pairs and nullable timestamps

```bash
grep -rniE '\b(is_[a-z_]+|has_[a-z_]+|[a-z_]+_at|deleted|archived|published|verified|active|banned|completed)\b' \
  supabase/migrations prisma/schema.prisma 2>/dev/null
grep -rnE $EX $SRC '(is[A-Z][A-Za-z]+|[a-z]+At|deleted_at|archived_at|published_at|verified_at)\b' . | head -80
```

- Two booleans encode four states; usually only three are meant. `is_active = true` with `deleted_at` set is the unintended one. Enumerate all combinations and mark which are impossible by design.
- A nullable timestamp is a two-state machine (`null` → set). Ask whether it can go back to `null`, and who is allowed to do that.

### 3. Stripe subscription status

Stripe's subscription statuses: `incomplete`, `incomplete_expired`, `trialing`, `active`, `past_due`, `unpaid`, `canceled`, `paused`. Check the provider docs for the current list.

```bash
grep -rnE $EX $SRC "incomplete|past_due|unpaid|canceled|trialing|paused" .
grep -rnE $EX $SRC "case ['\"](customer\.subscription\.[a-z_]+|invoice\.[a-z_]+|checkout\.session\.[a-z_.]+)['\"]" .
grep -rniE $EX $SRC 'isPro|is_pro|hasAccess|entitle|plan ?(===|!==)' .
```

Two machines, not one: Stripe's status and the app's own entitlement column (for example `profiles.plan`). Model the app's column, with Stripe events as the `on` triggers. For each Stripe status ask: what does the app's column become, and is that handled anywhere? Statuses with no handler are gaps.

### 4. Auth session

`anon → unverified → verified → expired → signed-out`, plus `deleted` and `banned` where they exist.

```bash
grep -rnE $EX $SRC 'email_confirmed_at|emailVerified|email_verified|verification|signOut|deleteUser|banned' .
```

Record what an unverified user can do, what happens to live sessions when a password is reset or an account is deleted, and whether a deleted user's session cookie still works.

### 5. Onboarding and setup flags

```bash
grep -rniE $EX $SRC 'onboard|setup_complete|has_completed|step ?(===|:)|wizard|welcome' .
```

Steps that are meant to be ordered. Ask whether step 3's route or action can be called directly without step 2, and whether completing onboarding twice duplicates anything.

### 6. Invitations, tokens, one-time things

```bash
grep -rniE $EX $SRC 'invite|invitation|token|accepted_at|expires_at|redeem|coupon|magic' .
```

`pending → accepted | declined | expired | revoked`. One-time means exactly once: accept twice, accept after expiry, accept as a different email than invited.

### 7. Entity lifecycles

Orders, bookings, posts, tickets, documents: `draft → published → archived`, `pending → paid → shipped → refunded`. Found by step 1. Note which role performs each transition; role is part of the guard.

### 8. Jobs, uploads, long-running work

```bash
grep -rniE $EX $SRC 'queued|processing|pending|failed|succeeded|completed|retry|upload' .
```

`queued → processing → succeeded | failed`. Look for a stuck state: `processing` with no timeout and no way back.

### 9. Optimistic UI

```bash
grep -rnE $EX $SRC 'useOptimistic|onMutate|optimistic|setQueryData|startTransition' .
```

`idle → pending → confirmed | rolled-back`. The server is the source of truth; the machine lives in the client. Record what the UI shows if the request fails, and whether a double click sends two requests.

## Deriving transitions

For each candidate machine:

1. **States** — every value the field can hold: enum members, literals written in code, literals in migrations and seed data, the default, and `null`.
2. **Write sites** — every place the field is assigned. This is the transition list.

   ```bash
   # replace `status` with the column name
   grep -rnE $EX $SRC "status['\"]?: ?['\"]|\.update\(\{[^}]*status|\\\$set[^}]*status|set status|SET status" .
   grep -rniE "update .* set .*status|new\.status|old\.status" supabase/ 2>/dev/null
   ```

   For each write site record: the `to` value, the trigger (`on`: user action, webhook event name, cron), and the guard. Check whether the write is conditional on the current value (`.eq('status','pending')`, `where status = 'pending'`). An unconditional write means every state can reach `to`, including ones that should not.
3. **Read sites** — where behaviour branches on the field. These are the consequences to assert in tests (access granted, button shown, email sent).
4. **Illegal transitions** — build the full `from × to` grid, cross out the transitions you found legitimate reasons for, and ask of every remaining pair "what breaks if this happens?". Keep the ones with a real answer, with the reason in `why`. Typical sources:
   - terminal states that must stay terminal (`canceled`, `refunded`, `deleted`, `expired`)
   - skipping a paid or verified step (`none → active` without checkout)
   - a transition performed by the wrong actor (user sets own `role`, own `plan`)
   - replays (the same webhook event or form post applied twice)
   - out-of-order events (an old `subscription.updated` arriving after `subscription.deleted`)
5. **Unreachable and dead-end states** — a state nothing writes, or a non-terminal state nothing leaves. Note them in the app map.

## Output format

Write `.prodproof/state-machines.json` exactly in this shape:

```json
{ "machines": [ { "name": "subscription", "entity": "profiles.plan",
  "states": ["none","active","past_due","canceled"],
  "transitions": [ { "from": "none", "to": "active", "on": "checkout.session.completed" } ],
  "illegal": [ { "from": "canceled", "to": "active", "why": "needs a new checkout" } ],
  "tests": ["tests/subscription.machine.test.ts"] } ] }
```

- `entity` is `table.column` (or `collection.field`; for client-only machines, the component or hook path).
- `states` uses the literal values stored, not prettier names.
- `on` is the real trigger: a Stripe event type, a server action name, a route, a cron path.
- `tests` is the path the test phase will write; one model-based test file per machine.
- If the app has no state at all beyond auth, still record the auth session machine. An empty `machines` array is valid for the schema but almost never true.

## Bugs each machine tends to expose

| Machine | What usually goes wrong |
|---|---|
| Subscription | `past_due` or `unpaid` still treated as paid; no handler for `invoice.payment_failed` or `customer.subscription.deleted`; access granted on the success page instead of the webhook; `canceled → active` by replaying an old event; out-of-order events overwrite newer state; cancel-at-period-end revokes immediately or never |
| Auth session | unverified email can use the app or claim an existing account; session survives password reset or account deletion; deleted user's rows remain reachable |
| Roles | the role field is writable by its owner through a generic profile update; admin decided by a client-readable cookie or header |
| Soft delete | `deleted_at` rows still returned by list, search or direct-id fetch; deleted rows still count toward or against plan limits |
| Boolean pairs | the fourth, unintended combination is reachable and renders or bills wrongly |
| Onboarding | later steps callable directly; re-running creates duplicate rows; a user stuck forever when a step fails halfway |
| Invitations | accepted twice; accepted after expiry or revocation; accepted by a different account than invited; token not single-use |
| Entity lifecycle | status set from client input with no guard on the current value; transitions allowed to non-owners; terminal states editable |
| Jobs / uploads | stuck in `processing` after a timeout; retry duplicates side effects (double email, double charge); failure leaves a half-written row |
| Optimistic UI | failure leaves the optimistic value on screen; double submit creates two rows; stale response overwrites a newer one |

Each row is a hypothesis to test, not a finding. Record it as a use case (category `security`, `payments` or `errors`) or as an entry in `illegal`; it becomes a finding only when a test or probe reproduces it.
