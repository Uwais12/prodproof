---
name: report
description: Phase 6 of prodproof. Writes the readiness receipt for the app - READINESS.md with a one-line verdict (SHIP, FIX THEN SHIP or HOLD), a per-surface table linking to evidence, findings fixed, open and accepted, tests added, and the manual steps left for the human - adds a CI workflow that re-runs the committed tests, and opens a pull request without merging it. Use at the end of a prodproof run, or when the user asks "is it ready?", "give me the report" or "open the PR".
---

# Report - the readiness receipt, CI and a pull request

## Goal

One document a non-expert can act on, backed by links to evidence; a CI workflow that keeps the tests running; a pull request the user reviews and merges themselves.

## Before you start

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" begin report
node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" status
node "${CLAUDE_PLUGIN_ROOT}/scripts/findings.mjs" summary
node "${CLAUDE_PLUGIN_ROOT}/scripts/findings.mjs" list --json
```

Read `audit-coverage.json`, `test-results.json`, `use-cases.json`, `state-machines.json`, `MANUAL.md`, `seo-report.md`, `market.md` (whichever exist). Report phases that were skipped as skipped.

## Steps

1. **Re-run the full suite** with the command in `test-results.json` and update that file. The receipt reports this run, not an earlier one.

2. **Decide the verdict.** Apply in order; do not negotiate with the rules:
   - `HOLD` - any `critical` finding is `open`, or a `critical` finding is `manual` and its step is not yet done (for example a leaked live key not rotated).
   - `FIX THEN SHIP` - any `important` finding is `open`; or a manual step blocks launch; or the suite is not green; or an applicable audit surface was not run.
   - `SHIP` - otherwise.
   `accepted-risk` findings and `minor` open findings do not change the verdict; they are listed.

3. **Write `.prodproof/READINESS.md`** from `${CLAUDE_PLUGIN_ROOT}/templates/READINESS.md`. Keep its structure. Requirements:
   - a line that reads exactly `Verdict: SHIP`, `Verdict: FIX THEN SHIP` or `Verdict: HOLD`, followed by one or two plain sentences saying why;
   - the per-surface table (`auth`, `database`, `payments`, `deploy`, `platform`, `performance`, `seo`): status `pass` / `partial` / `fail` / `n/a`, what was tried (from `audit-coverage.json`), links to evidence or tests;
   - findings by status: fixed (with links to `red.txt` / `green.txt` and the commit), open, accepted (with the user's reason), manual, and how many candidates were withdrawn;
   - tests added: counts by kind (use-case, edge-case, authorization, state-machine, failure-injection, UI invariant), use cases covered out of total, the exact command to run them;
   - manual steps remaining, copied from `MANUAL.md` in priority order;
   - what was not covered. State limits plainly: this is not a penetration test of production and not a compliance certificate.
   Evidence files are git-ignored: link committed tests and quote the decisive line of evidence in the receipt, so the PR reader can see it.

4. **Make sure `.prodproof/MANUAL.md` exists.** If nothing is left for the human, it says "Nothing left to do by hand."

5. **Add CI.** If `stack.json` `ci` is null, copy `${CLAUDE_PLUGIN_ROOT}/templates/ci.yml` to `.github/workflows/prodproof.yml` and adapt it: package manager, lint / typecheck / unit script names that exist in `package.json`, the start command and port from `target.json`, and the names (never values) of the secrets the tests need. If the repo already has a workflow, add the Playwright job to it instead of creating a second pipeline. List the repository secrets the user must create (test-mode keys only) in `MANUAL.md`.

6. **Commit** `.prodproof/` (except the ignored files), tests, fixes and the workflow on the working branch, in the repo's commit style. Check `git status` first: no env files, no `e2e/.auth/`, no evidence, no `keys.json`.

7. **Open a pull request.** Do not merge it here; merging is step 10 and needs the person's yes.
   ```bash
   git push -u origin "$(git rev-parse --abbrev-ref HEAD)"
   gh pr create --title "Production readiness: <verdict>" --body-file .prodproof/READINESS.md
   ```
   Confirm the current branch is not the default branch before pushing. If there is no remote or no `gh`, stop after the commit and tell the user how to push. Pushing and opening a PR are outward-facing: if the user has not already asked for a PR in this run, ask first.

8. **Open the results page.**
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/report.mjs" --open
   ```
   It writes `.prodproof/report.html` (verdict, every problem, every fix with proof, everything that passed, anything not checked) and opens it in the person's browser. Give them the path too.

9. **Show the summary in the terminal and ask what is next.** Put the summary `report.mjs` printed into your reply as it is (verdict, counts, numbered problems, fixes), then the PR link and the report path. Finish the phase first (`contract.mjs check report`, `contract.mjs done report`), so the stop hook does not send you back to work while you wait for the answer. Then one question, depending on where things stand:
   - Problems still open: **"Do you want me to apply the suggested fixes?"** If yes, go back to the `fix` skill for them, then return here.
   - Verdict is `SHIP`: **"Ready to ship? I can merge the pull request, which deploys to production, if you say so."**
   - Verdict is `FIX THEN SHIP` only because of `MANUAL.md` steps: list those steps and say you will ask again once they are done.

10. **Ship, only on a clear yes.** This is the one moment production may be touched, and only when all of these hold: the verdict is `SHIP`; the full suite just passed; the person answered yes to the ship question in this conversation (not earlier, not implied). Then merge the pull request (`gh pr merge --squash`, or the repo's usual way) so the host deploys it; do not run a manual production deploy and do not push to the default branch directly. Watch the deployment finish, open the live URL, check it returns 200, and say so. If anything fails, stop and report; do not retry blindly. If the answer is no or unclear, leave the PR open and say how to merge it later.

## Done when

`READINESS.md` exists with a valid verdict line (it must be `HOLD` while a critical finding is open); `MANUAL.md` exists.

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" check report
node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" done report
```

## Rules that matter here

- The receipt reports what the evidence shows. No "looks good"; every pass names what was tried.
- Never merge, push to the default branch, or deploy on your own initiative. Shipping happens only in step 10, after the person says yes.
- No secret values in the receipt, the PR body or the workflow. Secrets are referenced by name through repository secrets.
- Do not upgrade a verdict because the remaining work seems small. The rules above decide.
- Plain status words only in the receipt; no emojis.
