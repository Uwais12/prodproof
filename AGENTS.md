# Working on prodproof (for coding agents)

prodproof is a Claude Code plugin: skills (the method), zero-dependency Node scripts (the mechanics) and hooks (the enforcement). It audits *other people's* apps; this repo is the tool itself.

## Read first
- `docs/ARCHITECTURE.md` is the contract: skill names, artifact formats, every script's flags, each phase's checklist. If code and this doc disagree, fix one of them in the same change.

## Commands
```bash
npm test            # node --test, no install needed 
npm run check       # syntax-check every script
npm run validate    # claude plugin validate . --strict
node scripts/<name>.mjs --help
```
Run all three before calling a change finished.

## Map
| Path | What lives there |
|---|---|
| `skills/<phase>/SKILL.md` | One skill per phase (`run`, `quick`, `setup`, `map`, `test`, `audit`, `fix`, `grow`, `report`); depth in `references/` |
| `agents/` | `auditor`, `verifier`, `reviewer` subagents |
| `scripts/*.mjs` | CLIs; shared code in `scripts/lib/`; hook entry points in `scripts/hooks/` |
| `hooks/hooks.json` | Wires the three hooks |
| `schemas/` | JSON Schemas mirrored by `scripts/lib/validate.mjs` |
| `templates/` | Files the skills copy into a target app |
| `fixtures/leaky-saas/` | Deliberately vulnerable sample app. **Never "fix" its bugs**; they are listed in `PLANTED.md` |
| `evals/` | `claude plugin eval` cases. Running them spends tokens: ask first |
| `tests/` | One test file per area; `helpers.mjs` builds temp apps and local servers |

## Rules
1. Scripts: Node 20+, no dependencies, `--help` and `--json`, exit 0 clean / 1 problems / 2 usage.
2. Never print or log a secret value. Describe keys by name and shape (`shape()` in `scripts/lib/util.mjs`).
3. Probes refuse non-local hosts unless `--allow-remote`, and are never destructive without an explicit flag.
4. Skill frontmatter is `name` and `description` only. Keep `SKILL.md` short; put detail in `references/`.
5. A new guard rule needs an entry in both lists in `tests/hooks.test.mjs` (blocked and allowed).
6. A changed phase checklist needs `scripts/contract.mjs`, `tests/contract.test.mjs` and the table in `docs/ARCHITECTURE.md` updated together.
7. Claims need evidence: don't describe the skills as proven until eval results exist.

## Using prodproof inside someone's app (not this repo)
Follow `RUN.md` (works for any agent). With the plugin installed: `/prodproof:quick`, or `/prodproof:run` for everything. State lives in `.prodproof/`; `node scripts/contract.mjs status` says where a run stands and what the current phase still needs.
