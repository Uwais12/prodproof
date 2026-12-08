# Run prodproof on an app (instructions for a coding agent)

You were asked to use `Uwais12/prodproof` on the app in the current folder. Do this.

## 1. Get it

**Claude Code** (best: the safety guard and phase checks are enforced by hooks):

```bash
claude plugin marketplace add Uwais12/prodproof
claude plugin install prodproof@prodproof
```

The plugin loads in the next session. Tell the person to restart Claude Code in the app's folder and type `/prodproof:quick` (15 minutes, changes nothing) or `/prodproof:run` (everything). If you cannot install plugins, or want to start right now, use the clone route below.

**Any agent** (Codex, Cursor, Claude Code without the plugin, others):

```bash
git clone --depth 1 https://github.com/Uwais12/prodproof ~/.prodproof-tool   # or: git -C ~/.prodproof-tool pull
```

Needs Node 20+. No install step.

## 2. Follow the skill files as your instructions

- Quick check: run `node ~/.prodproof-tool/scripts/quick.mjs --open` first (it does the mechanical checks and opens the results page), then read `~/.prodproof-tool/skills/quick/SKILL.md` and do the rest of what it says.
- Full run: read `~/.prodproof-tool/skills/run/SKILL.md`, then each phase's `skills/<phase>/SKILL.md` as you reach it.
- Wherever a skill says `${CLAUDE_PLUGIN_ROOT}`, use `~/.prodproof-tool`.
- Where a skill names the `auditor`, `verifier` or `reviewer` agent, read `~/.prodproof-tool/agents/<name>.md` and either start a subagent with those instructions or do that role yourself in a separate pass. Never verify your own finding or review your own fix in the same pass.

## 3. Without hooks, you enforce the rules yourself

In the clone route nothing blocks you mechanically, so:

- Before any shell command that pushes, deploys, deletes, resets or touches a database or payments, ask the guard:
  `echo '{"cwd":"'"$PWD"'","tool_input":{"command":"<the command>"}}' | node ~/.prodproof-tool/scripts/hooks/guard.mjs` — exit code 2 means do not run it.
- Before saying a phase is finished: `node ~/.prodproof-tool/scripts/contract.mjs check <phase>` must exit 0. Then `contract.mjs done <phase>`.
- At the start of every session: `node ~/.prodproof-tool/scripts/contract.mjs status` to see where the run stands.

## 4. Just run

Do not stop to ask questions during the run. Make the sensible choice, note it in `.prodproof/DECISIONS.md`, and continue. If something is missing (Docker, a test key, web access), do what you can without it and mark the rest "not checked". Never use an unsafe key; start the app with it blank. Stop early only if the one place to test is production.

## 5. Always show the person the results

When the quick check or any phase ends, run `node ~/.prodproof-tool/scripts/report.mjs --open`. It writes `.prodproof/report.html`, opens it in their browser, and prints a summary. Show that summary in your reply (problems first), give the file path, then ask the question on its last line: **"Do you want me to apply the suggested fixes?"** If yes, fix them one at a time (reproduce, failing test, fix, passing test), re-run the report, and when nothing blocking is left ask: **"Ready to ship? I can open the pull request, and merge it to production if you say so."** Merge only on a clear yes.

## 6. Rules that always apply

1. Run `node ~/.prodproof-tool/scripts/verify-keys.mjs --live --write` first. Stop on any BLOCK.
2. Local or preview copy only. Never production, never live payment keys, never push to the default branch. The one exception: at the very end, if the verdict is SHIP and the person says yes when you ask, you may merge the pull request.
3. Never print a secret value.
4. A problem is only a finding once you have reproduced it and saved the evidence.
5. Never weaken a test to make it pass.
6. Work on a branch; end with a pull request for the person to review.
7. Anything only the person can do goes in `.prodproof/MANUAL.md` with exact steps.
