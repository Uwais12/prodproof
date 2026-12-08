# Production readiness — {{app}}

<!-- Written by the report phase to .prodproof/READINESS.md. Replace every {{placeholder}}.
     The verdict line below must be on its own line and be exactly one of:
       Verdict: SHIP
       Verdict: FIX THEN SHIP
       Verdict: HOLD
     Rules, applied in this order:
       HOLD           if any critical finding is open.
       FIX THEN SHIP  if any important finding is open, or a step in MANUAL.md blocks launch.
       SHIP           otherwise.
     Take the counts from `findings.mjs summary`, not from memory.
     Status words in tables: pass / partial / fail / n/a. No other markers.
     Every status needs an evidence link or it is "partial" at best. -->

Verdict: {{SHIP}}

{{one_or_two_sentences_why}}

Date: {{date}} · Branch: `{{branch}}` · Base: `{{baseSha}}` · Head: `{{headSha}}`
Target tested: {{baseUrl}} ({{local_or_preview}}) · Stack: {{stack_summary}}

## Summary

| | Critical | Important | Minor | Accepted risk |
|---|---|---|---|---|
| Fixed | {{n}} | {{n}} | {{n}} | — |
| Open | {{n}} | {{n}} | {{n}} | — |
| Accepted | — | {{n}} | {{n}} | {{n}} |
| Manual (needs you) | {{n}} | {{n}} | {{n}} | — |
| Withdrawn after verification | {{n}} | | | |

## Surfaces

<!-- One row per surface. "What was tried" comes from .prodproof/audit-coverage.json (the `tried` list).
     A surface that does not apply (no payments in the app) is n/a with the reason.
     "Nothing found" still lists what was tried. -->

| Surface | Status | What was tried | Findings | Evidence |
|---|---|---|---|---|
| auth | {{status}} | {{tried}} | {{ids_or_none}} | {{links}} |
| database | {{status}} | {{tried}} | {{ids_or_none}} | {{links}} |
| payments | {{status}} | {{tried}} | {{ids_or_none}} | {{links}} |
| deploy | {{status}} | {{tried}} | {{ids_or_none}} | {{links}} |
| platform | {{status}} | {{tried}} | {{ids_or_none}} | {{links}} |
| performance | {{status}} | {{tried}} | {{ids_or_none}} | {{links}} |
| seo | {{status}} | {{tried}} | {{ids_or_none}} | {{links}} |

## Findings fixed

<!-- Each has a failing run before the fix (red) and a passing run after (green), and passed independent review. -->

| ID | Severity | Surface | Title | Fix (commit) | Red | Green | Regression test |
|---|---|---|---|---|---|---|---|
| {{F-001}} | {{severity}} | {{surface}} | {{title}} | {{sha}} | [red](evidence/{{F-001}}/red.txt) | [green](evidence/{{F-001}}/green.txt) | `{{test_path}}` |

## Findings open

<!-- Reproduced but not fixed. Any critical here means HOLD; any important means FIX THEN SHIP. -->

| ID | Severity | Surface | Title | Location | Scenario | Evidence | Proposed fix |
|---|---|---|---|---|---|---|---|
| {{id}} | {{severity}} | {{surface}} | {{title}} | `{{file:line}}` | {{scenario}} | {{link}} | {{fix}} |

## Accepted risks

<!-- Known trade-offs kept on purpose, usually tied to a plan tier. State the risk, why it is accepted, and the mitigation in place. -->

| ID | Title | Why accepted | Mitigation | Revisit when |
|---|---|---|---|---|
| {{id}} | {{title}} | {{reason}} | {{mitigation}} | {{trigger}} |

## Manual steps remaining

<!-- From .prodproof/MANUAL.md. "Blocks launch" = yes forces FIX THEN SHIP. -->

| # | Step | Finding | Blocks launch | Done |
|---|---|---|---|---|
| {{n}} | {{step}} | {{id}} | {{yes_no}} | {{yes_no}} |

Full instructions: [MANUAL.md](MANUAL.md)

## Tests added

| Kind | Files | Tests | Passing | Notes |
|---|---|---|---|---|
| Use-case e2e (Playwright) | {{n}} | {{n}} | {{n}} | {{notes}} |
| Authorization A-vs-B | {{n}} | {{n}} | {{n}} | {{notes}} |
| State machines (model-based) | {{n}} | {{n}} | {{n}} | {{machines}} |
| Unit / integration | {{n}} | {{n}} | {{n}} | {{notes}} |
| UI invariants + accessibility | {{n}} | {{n}} | {{n}} | 390 and 1280 px |
| Repo invariants | {{n}} | {{n}} | {{n}} | {{notes}} |

Use cases covered: {{covered}} of {{total}} ([use-cases.json](use-cases.json))
Last full run: `{{command}}` → exit {{exitCode}} ([test-results.json](test-results.json))
Quarantined or skipped tests: {{list_with_reason_and_finding_or_none}}

## Not covered

<!-- What this run did not test or could not reach, stated plainly. An honest gap list is part of the receipt. -->

- {{gap}}

## Growth

- SEO: [seo-report.md](seo-report.md) — {{one_line}}
- Market: [market.md](market.md) — {{one_line}}

## How to re-run

```bash
{{install_command}}
{{start_command}}            # serves {{baseUrl}}
{{unit_test_command}}
{{e2e_command}}
```

CI: `.github/workflows/{{ci_file}}` runs lint, typecheck, unit tests and Playwright on every pull request.
Evidence files under `.prodproof/evidence/` are local to the machine that ran the audit and are not committed.

<!-- This receipt describes the state of commit {{headSha}} against a non-production target.
     It is not a penetration test of production and not a compliance certification. -->
