# Build plan

- [x] Architecture contract (`docs/ARCHITECTURE.md`)
- [x] Scripts: detect-stack, verify-keys, contract, findings, probe-rls, probe-webhook, probe-headers, scan-bundle
- [x] Hooks: guard, session-start, stop-contract
- [x] Tests for scripts and hooks (`npm test`)
- [x] Schemas, manifest, marketplace, CI, licence, README, CONTRIBUTING, SECURITY
- [x] Skills, agents, templates
- [x] Fixture app + evals (not yet run)
- [x] `claude plugin validate --strict`
- [x] Renamed to prodproof
- [ ] First real run on an app; publish eval results

## Not done yet (honest list)
- Evals have not been run (they spend tokens).
- No dynamic workflow for the audit fan-out; the orchestrator uses subagents.
- No Codex / Cursor manifests.
- MongoDB probe script (operator injection, unscoped queries) is guidance in the skill only.
