# Contributing

Thanks for helping. The project has one rule above the others: **evidence over claims**. A check that cannot show what it found is not finished, and neither is a pull request without a test.

## Set up

```bash
git clone https://github.com/Uwais12/prodproof && cd prodproof
npm test          # node --test, no install needed
npm run check     # syntax check every script
npm run validate  # claude plugin validate . --strict (needs Claude Code)
```

Try the plugin locally: `claude --plugin-dir .` inside any app.

## Where things go

| You want to | Change |
|---|---|
| Add or sharpen a check for a provider | `skills/audit/references/<provider>.md`: how to probe it, what a fix looks like |
| Add a mechanical probe | `scripts/<name>.mjs` + a test in `tests/` + a row in `docs/ARCHITECTURE.md` |
| Change what "done" means for a phase | `scripts/contract.mjs` + `tests/contract.test.mjs` + the table in `docs/ARCHITECTURE.md` |
| Block another dangerous command | `scripts/hooks/guard.mjs` + both lists in `tests/hooks.test.mjs` (blocked and allowed) |
| Teach it a bug it missed | plant it in `fixtures/leaky-saas`, add it to `PLANTED.md`, add or extend an eval |

## Rules for scripts

- Node 20+, zero dependencies, one file each, `--help` and `--json`.
- Never print a secret value. Describe a key by its name and shape.
- Probes are local-only by default and never destructive without an explicit flag.
- Exit 0 for clean, 1 for problems found, 2 for bad usage.

## Rules for skills

- Frontmatter is `name` and `description` only, so the skills stay portable.
- Keep `SKILL.md` short; put depth in `references/` and say when to read each file.
- Say exactly which script to run and which file to write. Follow `docs/ARCHITECTURE.md`; if a skill needs something new, change the contract first.

## Reporting a miss

If prodproof passed an app that had a real problem, open an issue with the smallest example that reproduces it. Those become fixture bugs and eval cases.
