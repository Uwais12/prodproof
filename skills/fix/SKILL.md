---
name: fix
description: Phase 4 of prodproof. Fixes verified findings one at a time, riskiest first, each with proof - a failing test saved as the "before", two or three root-cause hypotheses instead of a guess, the smallest root-cause change, the same test passing as the "after", and an independent review that the change fixes exactly this finding and nothing else. Leaves invariant tests for bug classes that can recur and lists human-only steps in MANUAL.md. Use after audit, or when the user asks to "fix the findings" or "fix F-003".
---

# Fix - one finding at a time, with a red and a green receipt

## Goal

No `critical` or `important` finding is left `open`: each is `fixed` with `red.txt` and `green.txt`, or `manual` / `accepted` with a reason. The full suite is green.

## Before you start

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" begin fix
node "${CLAUDE_PLUGIN_ROOT}/scripts/findings.mjs" list --status open
```

**Do not ask which findings to fix.** Fix every `critical` and `important` finding, most serious first. A fix that would change what the product does (pricing, who is meant to see what) is the one exception: leave that finding open, write the options in its `fix` field and in `.prodproof/DECISIONS.md`, and move on to the next. Only if the person asked at the start to check in: `contract.mjs pause "confirm which findings to fix"`, then ask.

Order: `critical` before `important` before `minor`; within a severity, auth, then payments, then data, then the rest. Work on the branch created in setup.

## Steps - repeat for each finding

1. **Read the finding and its evidence** (`.prodproof/evidence/<id>/`). Re-read the code at `location`. If the finding no longer reproduces, do not mark it fixed; send it back to a `verifier` agent.

2. **Red.** There must be a test that fails because of this bug. Use the one from the test phase (the finding's `useCase`) or write one now, named with the use-case id. Run only that test and save the output:
   ```bash
   mkdir -p .prodproof/evidence/F-003
   npx playwright test e2e/D2-invoice-isolation.spec.ts 2>&1 | tee .prodproof/evidence/F-003/red.txt
   ```
   The failure must be the assertion about the bug, not a setup error or timeout. If it fails for another reason, fix the test first.

3. **Root cause.** Write two or three hypotheses for why the bug exists and check each against the code and a quick experiment (log, query, request). Pick the one the evidence supports. No guess-fixes: if you cannot explain why the old code failed, you are not ready to change it.

4. **Fix the cause, minimally.** Change what makes the red test pass and nothing else: no refactors, no drive-by cleanups, no dependency bumps unless the finding is the dependency. Follow the repo's conventions and the fix patterns in the audit skill's `references/` for this stack. Database changes are new migration files, applied to the local database only.

5. **Green.** Run the same command and save the output:
   ```bash
   npx playwright test e2e/D2-invoice-isolation.spec.ts 2>&1 | tee .prodproof/evidence/F-003/green.txt
   ```
   Then run the related suites, lint and typecheck. If the test was changed between red and green in any way that loosens it, the receipt is void: restore the assertion.

6. **Independent review.** Start the `reviewer` agent with: the finding id, the diff for this fix only (`git diff` of the files touched), and the paths of `red.txt` and `green.txt`. It runs a spec pass (fixes exactly this finding; the test would fail without the change; nothing more) and a quality pass. Resolve every Critical and Important item it reports and repeat steps 5-6. Do not review your own fix in its place.

7. **Mark it fixed and commit.**
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/findings.mjs" set F-003 --status fixed
   ```
   One commit per finding, message in the repo's style, mentioning the finding id.

8. **Close the class.** If this class can recur (the finding has a `class`), fix the other instances the audit listed and leave a repo invariant test that fails when a new instance appears, for example:
   - every exported function in a `"use server"` file calls the auth helper;
   - no `NEXT_PUBLIC_*` variable name contains `SECRET`, `SERVICE_ROLE` or `PRIVATE`;
   - the Stripe webhook route calls `constructEvent` before reading the event;
   - every table created in a migration enables row-level security.
   Put it with the unit tests, title it with a D-category use-case id, and add that case to `use-cases.json`.

9. **Human-only steps.** Anything you cannot or must not do - rotate a leaked key, change a Vercel or Supabase dashboard setting, buy static IPs - goes to `.prodproof/MANUAL.md` (start from `${CLAUDE_PLUGIN_ROOT}/templates/MANUAL.md`): why, exact steps, how to verify, finding id. Then:
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/findings.mjs" set F-009 --status manual --reason "Key must be rotated in the Stripe dashboard; steps in MANUAL.md"
   ```
   Findings the user accepts: `--status accepted --reason "<their reason>"`. Never accept on the user's behalf. A red test tied to an accepted or manual finding is quarantined with `test.fixme(true, "<id> <reason>")`, never deleted.

## After the last finding

Run the full suite with the command recorded in `.prodproof/test-results.json` and rewrite that file with the new `exitCode` and `failing`. It must exit 0.

## Done when

No `critical` or `important` finding is `open`; every `fixed` finding has `red.txt` and `green.txt`; `test-results.json` has `exitCode` 0.

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" check fix
node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" done fix
```

## Rules that matter here

- One finding at a time. Do not batch fixes; a batch cannot be attributed or reverted cleanly.
- Never weaken an assertion, skip a test, or edit `red.txt` / `green.txt` by hand. They are command output.
- The fixer never grades itself: the reviewer decides whether the fix is acceptable.
- Removing a leaked secret from code does not fix it. It is fixed when rotated, which is a manual step.
- Never apply migrations, env changes or deploys to production. Never push to the default branch.
- If a fix needs a product decision (what should `past_due` users keep?), ask; do not decide silently.
