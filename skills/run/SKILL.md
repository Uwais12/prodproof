---
name: run
description: Takes an existing, AI-built web app (any JavaScript or TypeScript web app; deepest on Next.js, Supabase, MongoDB, Clerk, NextAuth, Stripe, Vercel) to production-ready and proves it. Runs seven resumable phases - setup, map, test, audit, fix, grow, report - leaving committed tests, reproduced findings, fixes with before/after evidence and a readiness receipt with a SHIP / FIX THEN SHIP / HOLD verdict in a pull request. Use when the user asks to make an app production-ready, audit it before launch, "is this safe to ship", or to continue an earlier prodproof run. Also use when the user says "prodproof my app".
---

# prodproof - the full run

## Goal

Run the seven phases in order inside the user's app, on a branch, against a local or preview copy. Each phase has its own skill and a contract checked by script; you coordinate and delegate, without stopping to ask.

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
   - All phases finished: open the report (`report.mjs --open`) and show its summary.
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
3. Refresh the results page (no browser pop-up mid-run): `node "${CLAUDE_PLUGIN_ROOT}/scripts/report.mjs"`. It always reflects the run so far; open it for the person with `--open` at the end. Each time you open it, also paste the summary it prints into your reply, so the person sees the result in the terminal as well as in the browser.
4. Tell the user in two or three lines what the phase found, then move on.

## Just run: do not stop to ask

The person asked for the audit, so do the audit. **Do not ask questions during the run.** Make the sensible choice, write it down, keep going. They get one summary at the end and at most two questions there (apply any remaining fixes? ship?).

- Every choice you would have asked about goes in `.prodproof/DECISIONS.md` as one line: what you chose and why. The report links it.
- Use-case list: write it, do not ask for confirmation. Err on the side of more cases.
- Findings: fix every `critical` and `important` one. Do not ask which.
- Something is missing (Docker, a test key, a preview URL, web access): do not ask for it. Do everything that does not need it, mark that part "not checked" with the reason, and carry on. If a whole phase cannot run, skip it:
  ```bash
  node "${CLAUDE_PLUGIN_ROOT}/scripts/contract.mjs" skip <phase> "<why>"
  ```
- A key is unsafe (live payment key, production auth key): never use it and never ask for another. Start the app with that variable blank, skip the checks that need it, and note it. A leaked secret is a finding, not a question.

Only three things may stop the run before the end:
1. The only place to test is production. Stop and say so.
2. A fix would change what the product does (pricing, who can see what by design). Leave that finding open with the options written down, and continue with the rest.
3. The person told you at the start to check in ("ask me first", "walk me through it"). Then pause after `map` and before `fix`, using `contract.mjs pause "<what you need>"` before the question.

## Delegation

- **Audit surfaces:** one `auditor` agent per applicable surface (`auth`, `database`, `payments`, `deploy`, `platform`, `performance`), started in parallel in a single message. Each gets one surface and the reference files for this stack.
- **Every candidate finding:** a fresh `verifier` agent that reproduces it from scratch or withdraws it. This includes candidates filed by the test phase. You never promote a finding yourself.
- **Every fix:** the `reviewer` agent, spec pass then quality pass, before the finding is marked fixed.
- Large enumeration or test-writing work may go to general subagents, one task each. Agents communicate through the files in `.prodproof/`; keep their transcripts out of your context and keep only their short reports.
- If subagents are unavailable, do the same work sequentially and keep the separation: finish the audit of a surface, then re-reproduce each candidate from the finding text alone before promoting it.

## If something goes wrong

- A phase cannot meet its contract (no Docker for local Supabase, no Stripe test keys, no web access): do the part that is possible; if nothing is, `contract.mjs skip <phase> "<what is missing>"` and continue. A skipped phase is reported as skipped in the receipt and makes the verdict at best `FIX THEN SHIP` if an audit surface was not run.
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
