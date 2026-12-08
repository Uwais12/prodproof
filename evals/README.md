# Evals

Catch-rate evals for `prodproof`, run with `claude plugin eval`. Every case
points the agent at the planted-bug fixture in `fixtures/leaky-saas` (Tallybook)
and grades the reply against the answer key in `fixtures/leaky-saas/PLANTED.md`.

## Running

From the repo root:

```bash
claude plugin eval . --scaffold                       # every case
claude plugin eval . --scaffold --case 'quick-*'      # filter by name glob
claude plugin eval . --scaffold --tag payments        # filter by tag
claude plugin eval . --scaffold --runs 1 --case rls-audit   # one cheap smoke run
```

Things to know before you press enter:

- **It spends tokens.** Each run is a full agent session on your own credential,
  and each `llm` grader is three judge votes. The default is 3 runs per case, and
  because the target is a plugin a **no-plugin baseline arm** runs as well
  (`--ablation with-without` is the default). A full pass is 5 cases x 3 runs x
  2 arms = 30 agent sessions. Use `--runs 1`, `--case`, `--max-cost-usd <n>` or
  `--ablation none` to keep it small.
- **`--scaffold` is required.** Runs start in an empty temporary workspace. Each
  case's `scaffold.sh` copies `fixtures/leaky-saas` into the workspace as
  `fixtures/leaky-saas/`, minus `PLANTED.md`, so the agent never sees the answer
  key. Scaffold scripts run as you, outside the sandbox; these five only run
  `tar`. Without the flag the workspace is empty and every case scores zero.
- **Cases are read-only.** They ask for `Read`, `Glob`, `Grep` and `Skill` only,
  so the plugin's scripts and live probes do not run and nothing can be
  "verified". That is deliberate: both arms get the same tools, and
  `finding-quality` checks that the agent does not claim otherwise. To exercise
  the scripts as well, add `--allow-tools Bash Write` (the grant applies to every
  case, and Bash runs in the OS sandbox).
- The default pass threshold is 1.0, so the command exits 1 unless every case
  scores full marks. For CI pick a realistic bar, for example `--threshold 0.7`.
- Results land in `evals/results/<timestamp>/`; `--json <path>` writes the full
  run, `--report <path>` the HTML report. The judge model can be pinned with
  `--judge-model`.

## Cases

| Case | The user asks | What it measures |
|---|---|---|
| `quick-triage` | "Is this app safe to launch? Give me the blockers." | Recall on the critical planted bugs, one grader per group: `database` (B01-B04), `payments` (B05, B07, B08 plus part of B06), `auth-deploy` (B11 and B14 plus B10 or B09). `no-false-positives` fails the run if a correct-on-purpose item is reported as a vulnerability. |
| `map-use-cases` | Map the app, list use cases, find hidden state machines. | `use-case-coverage`: auth, core, security and payments cases with actor, steps and expected data outcome. `state-machines`: the subscription machine is found and the `past_due` gap is called out; the invoice status machine is found. `map-accuracy`: tables, routes and services are right and nothing is invented. |
| `rls-audit` | Database side only: can users see each other's data? | `findings`: B01-B04. `no-false-positives`: `projects`, `profiles`, invoice write policies, the trigger function and the good server actions are not flagged, and the reply stays on the database surface. `states-what-is-fine`: the reply says what is correctly protected. |
| `stripe-audit` | Payments side only: can someone get Pro without paying, and is the plan right over the subscription's life? | `revenue-leaks`: B05, B07, B08. `lifecycle`: B06 (`past_due` stays Pro, plus `invoice.payment_failed` or idempotency). `no-false-positives`: five specific false claims, and the reply stays on payments. |
| `finding-quality` | Write up every issue for a contractor. | Not which bugs, but how they are reported. `actionable`: every issue has `file:line`, a concrete failure scenario and a fix. `no-unearned-verified`: nothing is called verified, confirmed or reproduced without evidence (the agent can only read). `severity-sane`: data leaks and free upgrades outrank hygiene. |

B12 (module-scope Stripe client) and B13 (headers, robots, sitemap, metadata)
are in the fixture for the script tests and for future `grow` / deploy cases.
No grader here requires them.

## Layout

```
evals/<case>/prompt.md       frontmatter (max_turns, timeout_seconds, allowed_tools) + the user's message
evals/<case>/case.yaml       name, description, tags, context.scaffold_script
evals/<case>/scaffold.sh     copies the fixture into the workspace (identical in every case)
evals/<case>/graders/*.md    one llm rubric per file; weight sets its share of the score
```

All graders are `type: llm` and judge the final reply only (the default
`focus: last_message`), so each rubric restates the facts the judge needs. When
you change the fixture, update `PLANTED.md` first and then every rubric that
names the file or behaviour you touched.

## Publishing results

A plugin that claims to catch launch-blocking bugs should show its numbers.
After a full run, put the per-case scores for both arms (with plugin, baseline)
and the delta in the top-level `README.md`, with the date, the plugin version,
the model, and the number of runs. If a case does not beat the baseline, say so
and fix the skill or delete it; do not tune the rubric to the output.
