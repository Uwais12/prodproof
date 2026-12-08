---
name: map
description: Phase 1 of prodproof. Reads an existing web app end to end and writes what it is supposed to do - an app map (purpose, roles, features, data model with the owner column of every table, external services, env vars, public vs private routes, plan limits), a use-case inventory with ids and expected database side effects, and the implicit state machines (auth session, subscription, onboarding, entity lifecycles) including illegal transitions. Use after setup, or when the user asks to "map the app", "list the use cases" or "what does this app actually do".
---

# Map - understand the app

## Goal

Three files that later phases test against. If a route, server action or table is missing here, it will not be tested or audited.

- `.prodproof/app-map.md`
- `.prodproof/use-cases.json`
- `.prodproof/state-machines.json`

## Before you start

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" begin map
```

Read `.prodproof/stack.json` and `.prodproof/target.json`. If either is missing, run the `setup` skill first.

## Steps

1. **Read the code in order.** Follow `references/reading-order.md`: it gives the order and the grep/find commands to enumerate routes, route handlers, server actions, tables and owner columns, RLS policies, webhooks, crons, env usage and external SDKs. Read env files by key name only. For a large app, delegate enumeration of separate areas to subagents and keep only their lists.

2. **Look at the running app.** With the target booted, visit the public pages and sign-in flow (browser tool if available, otherwise `curl`) to confirm what the code suggests. Record what you verified live under "Live facts checked"; mark anything read but not confirmed as such.

3. **Write `.prodproof/app-map.md`** from `${CLAUDE_PLUGIN_ROOT}/templates/app-map.md`. Keep every section heading. Rules:
   - Data model: one row per table/collection with its **owner column** (`user_id`, `org_id`, or "none - public" / "none - server only"). A user-data table with no owner column is a note for the audit.
   - Routes: every page, route handler and server action, marked public or private, with how it is protected (middleware, in-handler check, RLS, nothing).
   - Env vars: names only, by environment.
   - Plans & limits: what each plan grants and where it is enforced in code.

4. **Write `.prodproof/use-cases.json`.**
   ```json
   { "app": "acme", "cases": [
     { "id": "D2", "category": "security", "title": "User B cannot read User A's invoices",
       "actor": "signed-in user", "preconditions": ["two users exist", "user A has an invoice"],
       "steps": ["sign in as B", "request A's invoice by id"],
       "expect": { "ui": "404 or redirect", "data": "no rows returned; nothing written" },
       "tests": [] } ] }
   ```
   - `id`: category letter + number. `auth` A, `core` C, `security` D, `payments` P, `responsive` R, `errors` E, `seo` S. The letter must match the category.
   - `expect.data` is required: say what the database looks like afterwards (row created with which owner, nothing written, status changed to what).
   - Cover at least: sign up / sign in / sign out / reset (A); every core feature's create-read-update-delete (C); one D case per user-scoped resource (B cannot read, change or delete A's) plus unauthenticated access to each private route and server action; every plan boundary, checkout, cancel, failed payment (P); each key page at 390 and 1280 px (R); empty states, not-found, validation errors, provider down (E); public page metadata (S).
   - Leave `tests` empty; the test phase fills it.

5. **Write `.prodproof/state-machines.json`.** Read `references/state-machine-hunting.md` first: it lists where implicit state hides and how to derive transitions from write sites.
   ```json
   { "machines": [ { "name": "subscription", "entity": "profiles.plan",
     "states": ["none","active","past_due","canceled"],
     "transitions": [ { "from": "none", "to": "active", "on": "checkout.session.completed" } ],
     "illegal": [ { "from": "canceled", "to": "active", "why": "needs a new checkout" } ],
     "tests": [] } ] }
   ```
   Every `from`/`to` must be a declared state; every transition needs `on`. Always consider: auth session, subscription (if payments), onboarding, and each entity with a status column. Record states the provider has but the code ignores (for example Stripe `past_due`, `unpaid`, `incomplete_expired`): those gaps are the likely bugs. If the app truly has no state machine, write the auth session one; an empty list hides work.

6. **Completeness check.** Re-run the enumeration commands and confirm every route, route handler and server action appears in `app-map.md`, and every user-scoped table has a D use case. Add what is missing.

7. **Checkpoint.** Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" pause "confirm the use-case list"` first, then show the user the use-case list (id + title, grouped by category) and the state machines, and ask what is missing or wrong. Skip only if the user asked for a run without stops.

## Done when

`app-map.md` is non-empty; `use-cases.json` is valid with at least 5 cases including at least one each of `auth`, `core`, `security`; `state-machines.json` is valid.

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" check map
node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" done map
```

## Rules that matter here

- Describe what the code does, not what the README claims. Where they differ, write both.
- Do not change app code in this phase. Suspected bugs go in a "Suspicions" note at the end of `app-map.md` for the audit phase; they are not findings yet.
- Never copy secret values into the map. Names only.
- Use cases describe intended behaviour. If the code and the obvious intent disagree (a paid feature reachable on the free plan), write the intended behaviour; the test will go red and become a finding.
