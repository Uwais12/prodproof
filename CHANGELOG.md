# Changelog

## Unreleased

- Works on any JS/TS web app: stack detection for more frameworks, databases, auth and payment providers and hosts, reported as deep or general checks.
- New audit references: `any-stack.md` and `firebase.md`.
- Key and bundle checks understand `VITE_`, `PUBLIC_`, `NUXT_PUBLIC_`, `EXPO_PUBLIC_`, `REACT_APP_` and other build outputs.
- README diagrams, example report, `AGENTS.md`.
- The results page was redesigned (problems first, filters, suggested fixes, a copy-and-paste fix prompt); the terminal shows the same summary and the agent asks before applying fixes and before shipping.
- Results page: `report.mjs` renders `.prodproof/report.html` and opens it; `quick.mjs` runs the mechanical quick check in one command.
- `RUN.md`: any coding agent can fetch and run prodproof from one sentence.

## 0.1.0

First version.

- Skills for the seven phases (setup, map, test, audit, fix, grow, report), a quick triage and an orchestrator.
- Scripts: stack detection, key verification (with live provider checks), phase contracts, findings ledger, Supabase RLS probe, Stripe webhook probe, security-header probe, client-bundle secret scan.
- Hooks: shell guard, session state, phase contract on stop.
- Fixture app with 14 planted bugs and an eval suite.
