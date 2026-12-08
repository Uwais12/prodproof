---
name: run
description: Takes an existing, AI-built web app (any JavaScript or TypeScript web app; deepest on Next.js, Supabase, MongoDB, Clerk, NextAuth, Stripe, Vercel) to production-ready and proves it. Runs seven resumable phases - setup, map, test, audit, fix, grow, report - leaving committed tests, reproduced findings, fixes with before/after evidence and a readiness receipt with a SHIP / FIX THEN SHIP / HOLD verdict in a pull request. Use when the user asks to make an app production-ready, audit it before launch, "is this safe to ship", or to continue an earlier prodproof run. Also use when the user says "prodproof my app".
---

# prodproof - the full run

## Goal

Run the seven phases in order inside the user's app, on a branch, against a local or preview copy. Each phase has its own skill and a contract checked by script; you coordinate, delegate and stop at two checkpoints.

| # | Phase id | Skill | Produces |
|---|---|---|---|
| 0 | `setup` | `/prodproof:setup` | `stack.json`, `target.json`, `keys.json`, working branch |
| 1 | `map` | `/prodproof:map` | `app-map.md`, `use-cases.json`, `state-machines.json` |
| 2 | `test` | `/prodproof:test` | committed tests, `test-results.json`, candidate findings |
| 3 | `audit` | `/prodproof:audit` | verified `findings.jsonl`, `evidence/`, `audit-coverage.json` |
| 4 | `fix` | `/prodproof:fix` | fixes with `red.txt` / `green.txt`, `MANUAL.md` |
| 5 | `grow` | `/prodproof:grow` | `seo-report.md`, `market.md` |
| 6 | `report` | `/prodproof:report` | `READINESS.md`, CI workflow, pull request |

Everything is written under `.prodproof/` at the app root.

## Start or resume

1. Run from the app's root. Read the repo's `AGENTS.md` / `CLAUDE.md`.
2. Ask the state where the run is:
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" status
   ```
   - A phase is current: continue it; the output lists what its contract still needs.
   - No current phase: start the one shown as `next`.
   - All phases finished: show `READINESS.md` and ask whether to re-run a phase.
   Never restart from the beginning because context was lost; the files are the memory. Read the artifacts of finished phases instead of redoing them.
3. Note what the user asked for at the start: scope (all phases or some), and whether to run without stopping.

## Run each phase

For each phase in order:

1. Invoke the phase's skill (`setup`, `map`, `test`, `audit`, `fix`, `grow`, `report`) and follow it completely. It begins with `contract.mjs begin <phase>`.
2. When you believe it is finished:
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" check <phase>
   node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" done <phase>
   ```
   `check` exits 1 and lists what is missing. Do the missing work; do not edit artifacts just to satisfy the check. `done` is refused while the contract is unmet.
3. Refresh the results page (no browser pop-up mid-run): `node "${CLAUDE_PLUGIN_ROOT}/scripts/report.mjs"`. It always reflects the run so far; open it for the person with `--open` at both checkpoints and at the end. Each time you open it, also paste the summary it prints into your reply, so the person sees the result in the terminal as well as in the browser.
4. Tell the user in two or three lines what the phase found, then move on.

## Checkpoints

Two by default. Skip them only if the user said to run without stopping.

- **After `map`:** show the use-case list (ids and titles by category) and the state machines; ask what is missing or wrong. Update the files with the answer before testing.
- **Before `fix`:** show the open findings (id, severity, title, proposed fix); ask which to fix, which to accept, which the user will do by hand.

Run the pause before asking the question; otherwise the stop hook sends the session back to work. The next `contract.mjs check` or `begin` resumes:
```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" pause "<what you are waiting for>"
```
Also stop and ask - in any mode - when setup reports a blocked key, when the only available target is production, or when a fix needs a product decision.

## Delegation

- **Audit surfaces:** one `auditor` agent per applicable surface (`auth`, `database`, `payments`, `deploy`, `platform`, `performance`), started in parallel in a single message. Each gets one surface and the reference files for this stack.
- **Every candidate finding:** a fresh `verifier` agent that reproduces it from scratch or withdraws it. This includes candidates filed by the test phase. You never promote a finding yourself.
- **Every fix:** the `reviewer` agent, spec pass then quality pass, before the finding is marked fixed.
- Large enumeration or test-writing work may go to general subagents, one task each. Agents communicate through the files in `.prodproof/`; keep their transcripts out of your context and keep only their short reports.
- If subagents are unavailable, do the same work sequentially and keep the separation: finish the audit of a surface, then re-reproduce each candidate from the finding text alone before promoting it.

## If something goes wrong

- A phase cannot meet its contract (no Docker for local Supabase, no Stripe test keys, no web access): say exactly what is missing, `pause`, and offer the choices - supply it, skip the phase, or continue with reduced coverage. A skipped phase is reported as skipped in the receipt and makes the verdict at best `FIX THEN SHIP` if an audit surface was not run.
- The guard hook blocks a command: do not rephrase the command to get around it. If the step is really needed, it goes to `.prodproof/MANUAL.md` for the user.
- Parts of the stack are listed under `general` in `stack.json` (no dedicated reference file yet): run every phase anyway. The method is the same on any stack; use `skills/audit/references/any-stack.md` for those parts, and say in the receipt which parts had deep checks and which had general ones.

## Hard rules for the whole run

1. Evidence over claims. A finding without a reproduction is a candidate; a fix without red and green output is not fixed.
2. Never touch production on your own: local or preview only, Stripe test mode only, never push to the default branch, never `vercel --prod`. The single exception is the ship step at the very end, and only after the person says yes to it in this conversation.
3. Never print, log or commit secret values. Refer to keys by name.
4. Never weaken an assertion to make a test pass. A red test is a test bug (fix the test) or an app bug (file a finding).
5. The fixer never grades itself: findings go to the `verifier`, fixes to the `reviewer`.
6. Follow the target repo's conventions: its docs, linters, test runner, package manager, commit style.
7. Anything only the human can do goes to `.prodproof/MANUAL.md` with exact steps. It is never done silently and never skipped silently.

## Finish

After `report` is done: give the verdict, the PR link, the three most important next steps, and the count of tests added and findings fixed. Do not merge the PR.
