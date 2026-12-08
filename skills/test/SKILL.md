---
name: test
description: Phase 2 of prodproof. Turns the use-case inventory into committed tests in the app's own repo - a Playwright harness with one signed-in storage state per role and seeded rows owned by another user, one or more tests per use case with the id in the title, edge-case tests, model-based tests for each state machine, user-A-versus-user-B authorization tests, failure injection, accessibility and UI invariants at phone and desktop widths. Runs them and files every real app bug as a candidate finding. Use after map, or when the user asks to "write tests for this app" or "cover the use cases".
---

# Test - prove what works and what does not

## Goal

Every use case in `.prodproof/use-cases.json` has at least one plain test in the repo that runs without an LLM. Every red test is either a fixed test bug or a filed app bug.

## Before you start

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" begin test
```

Read `.prodproof/stack.json`, `target.json`, `use-cases.json`, `state-machines.json`, `app-map.md`. Use the repo's existing runner and conventions if `stack.json` lists any (`vitest`, `jest`, `playwright`); otherwise add `vitest` for unit/integration and `@playwright/test` for end-to-end, as dev dependencies, with the repo's package manager.

## Steps

1. **Harness first.** Read `references/harness.md` and `references/auth-recipes.md` (only the section for the provider in `stack.json` `auth`). Build the walking skeleton before any use-case test:
   - copy `${CLAUDE_PLUGIN_ROOT}/templates/playwright/playwright.config.ts` to the repo root and `auth.setup.ts` to `e2e/` (merge with an existing config rather than overwrite); delete the provider blocks that do not apply;
   - a setup project that signs in each role and saves `e2e/.auth/userA.json` and `e2e/.auth/userB.json` (add `admin` or other roles from the app map);
   - `e2e/support/seed.ts` and `teardown.ts`: create the test users and **foreign rows** - for every user-scoped table, rows owned by userB and one by userA, tagged `prodproof-test` - and remove them afterwards;
   - a helper that reads the database directly so tests can assert state, not only UI;
   - one passing smoke spec. Do not go on until `npx playwright test` is green with it.

2. **One test per use case, id in the title.**
   ```ts
   test("D2 user B cannot read user A's invoices", async ({ browser }) => { /* … */ });
   ```
   File names carry the id too (`e2e/D2-invoice-isolation.spec.ts`). Assert `expect.ui` and `expect.data` from the use case: after the UI step, read the database and check the row. Use role and label locators, not CSS chains. After writing a test, add its path to that case's `tests` in `use-cases.json`.

3. **Edge cases.** Read `references/edge-cases.md`. For each server action, route handler and core function, enumerate: 0 / 1 / max / max+1; unicode, emoji, very long input; another user's id; the same request twice (idempotency, double submit); ordering and concurrency; not found; invalid input; unauthenticated; expired session. Write the ones that can actually occur as unit/integration tests under the matching use-case id.

4. **Authorization, A versus B.** For every user-scoped route, route handler and server action in the app map: as userB, read, update and delete userA's seeded row by id, both through the UI and by direct HTTP with userB's storage state. Expect 403/404 and an unchanged row. These are D cases; add cases to `use-cases.json` if the map missed a resource.

5. **State machines.** Read `references/state-machines.md`. For each machine in `state-machines.json`, write a model-based test with fast-check `fc.commands` at `tests/<name>.machine.test.ts`: every legal transition moves the real system to the model's state; every `illegal` transition is rejected and leaves state unchanged. Give the test a use-case id in its title and record the file in the machine's `tests`. For payments, read `references/stripe-testing.md` (signed fake events, test clocks, `stripe trigger`); assert `sk_test_` before any Stripe call.

6. **Failure injection.** With `page.route()`, make the database API, Stripe and other providers return 500, time out or abort during each core write. Expect a visible, recoverable error and no half-written rows (pattern in `references/edge-cases.md`). These are E cases.

7. **UI invariants and accessibility.** Read `references/ui-invariants.md`. Copy `${CLAUDE_PLUGIN_ROOT}/templates/playwright/ui-invariants.spec.ts` to `e2e/`, fill `ROUTES` from the app map, and run at 390 and 1280 px: no horizontal overflow, no console errors, no 4xx/5xx responses, a `main` landmark, visible focus, no serious or critical axe-core violations. These are R cases.

8. **Run everything and classify each red test.**
   - **Test bug** (wrong locator, missing seed, race in the test): fix the test. Never weaken or delete an assertion, widen a matcher, or add a retry to get green.
   - **App bug** (the app does not do what the use case says): leave the test red, save the output, and file it:
     ```bash
     node "${CLAUDE_PLUGIN_ROOT}/scripts/findings.mjs" add --surface database --severity critical \
       --title "User B can read user A's invoices" --location "app/api/invoices/[id]/route.ts:12" \
       --scenario "As userB, GET /api/invoices/<A's id> returns 200 with A's invoice" \
       --use-case D2 --class idor-unscoped-query
     ```
     It prints the id. Save the failing output to `.prodproof/evidence/<id>/test-output.txt`. The finding stays `candidate` until the audit phase's verifier reproduces it.
   - **Flaky**: find the cause. If it cannot be fixed now, quarantine with `test.fixme(true, "<finding id> flaky: <reason>")` and file a `minor` finding. Never skip silently.

9. **Write `.prodproof/test-results.json`** after the final full run:
   ```json
   { "command": "npx vitest run && npx playwright test", "exitCode": 1, "failing": ["D2", "P4"] }
   ```
   `command` is exactly what you ran; `failing` lists the use-case ids of red tests. Each id must have a finding with that `useCase`.

10. **Commit** the harness and tests on the working branch, following the repo's commit conventions.

## Done when

Every use case lists at least one test file that exists and contains its id; `test-results.json` exists; every failing id is referenced by a finding.

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" check test
node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" done test
```

## Rules that matter here

- Never weaken an assertion to make a test pass. Red means test bug or app bug; decide which and act.
- Do not fix app bugs in this phase. File them; the fix phase needs the red test as its "before".
- Tests run against the target in `target.json` only: local or preview, Stripe test mode. The auth setup refuses live-looking keys; do not bypass it.
- Seed data is tagged `prodproof-test` and removed in teardown. Never run seed or teardown against a production database.
- No secrets in test files or snapshots. Read them from the env file named in `target.json`.
- Tests must not depend on each other's order or on leftover data.
