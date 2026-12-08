# Finding format

Read this when you are about to record, verify or update a finding in `.prodproof/findings.jsonl`.

## The object

One JSON object per line, validated against `schemas/finding.schema.json`. Never edit the file by hand; use `findings.mjs`.

```json
{ "id": "F-001", "surface": "database", "severity": "critical", "title": "…",
  "location": "supabase/migrations/0007.sql:14", "scenario": "As user B, GET /rest/v1/invoices?user_id=eq.A returns 3 rows",
  "evidence": [".prodproof/evidence/F-001/anon-select.txt"], "fix": "…",
  "status": "open", "useCase": "D2", "class": "rls-permissive-policy" }
```

## Field rules

| Field | Rule |
|---|---|
| `id` | `F-` + zero-padded number. Leave it out: `findings.mjs add` assigns the next free id and prints it. |
| `surface` | Exactly one of `auth`, `database`, `payments`, `deploy`, `platform`, `performance`, `seo`. Pick where the fix lands, not where you noticed it. |
| `severity` | `critical`, `important`, `minor`, `accepted-risk`. See the rubric below. |
| `title` | One line, states the defect, not the topic. "Webhook accepts unsigned events", not "Webhook security". |
| `location` | `path:line` of the code or config that must change. For dashboard-only settings use the setting path, e.g. `Vercel > Settings > Deployment Protection`. |
| `scenario` | A concrete actor, request and observed result: "As userB, PATCH /api/projects/<userA id> returns 200 and the row changes". No "could", "might", "potentially". |
| `evidence` | Paths relative to the app root, under `.prodproof/evidence/<id>/`. A finding cannot become `open` unless at least one path exists. |
| `fix` | The proposed change in one or two sentences, naming the file. If only a human can do it, start with `MANUAL:`. |
| `status` | The auditor always writes `candidate`. Only the verifier promotes. |
| `useCase` | The use-case id from `.prodproof/use-cases.json` this breaks (e.g. `D2`), when one exists. Required when the finding came from a failing test. |
| `class` | Kebab-case slug of the bug class, from the reference file that led you here (e.g. `webhook-unverified`). Same class = same slug, so the fix phase can search for siblings. |

## Severity rubric

- `critical`: another person's data or money is exposed or changeable now, by an attacker with no special access, or secrets are public. Examples: userB reads userA's rows; anon can insert into a table; webhook accepts unsigned events and grants a plan; client-supplied price is charged; service-role key in the client bundle; admin check is a forgeable cookie; cron route runs without a secret; preview deployment writes to the production database.
- `important`: real users will hit it or an attacker needs one more condition. Examples: `past_due` keeps paid access; no `invoice.payment_failed` handling; no rate limit on sign-in; open redirect on the login `next` parameter; missing webhook idempotency; no error boundary so a thrown error shows a blank page; no error reporting; no backup you have restored from.
- `minor`: hygiene with low exploitability or impact. Examples: `x-powered-by` header present; missing `Referrer-Policy`; a missing index on a small table; no `not-found.tsx`.
- `accepted-risk`: a trade-off forced by the plan tier or platform, where the correct action is a mitigation and an informed decision, not a code fix. Examples: Atlas network access `0.0.0.0/0` on Vercel without static egress IPs; production not covered by Deployment Protection on a plan that only protects previews. Always state the mitigation and what upgrade removes the risk.

Rate by demonstrated impact on the target you probed, not by the worst case you can imagine. If you could not reproduce it, it stays `candidate` and the verifier decides.

## Status lifecycle

```
candidate -> open | withdrawn
open      -> fixed | accepted | manual
```

- `candidate`: written by an auditor or by the test phase. Not yet a finding.
- `open`: the verifier reproduced it independently. Needs at least one existing evidence path.
- `withdrawn`: the verifier could not reproduce it. Keep the line; it documents what was tried.
- `fixed`: needs `.prodproof/evidence/<id>/red.txt` and `green.txt`.
- `accepted`: the human accepted the risk (always the end state for `accepted-risk` severity, after they confirm).
- `manual`: the remaining step is in `.prodproof/MANUAL.md`.

`findings.mjs` refuses invalid transitions. Do not work around a refusal; supply what is missing.

## Commands

```bash
F="${CLAUDE_PLUGIN_ROOT}/scripts/findings.mjs"
node "$F" list [--status open]     # all findings; append --json for machine output
node "$F" summary                   # counts by status and severity
node "$F" add --from '{"surface":"payments","severity":"critical","title":"Webhook accepts unsigned events","location":"app/api/stripe/webhook/route.ts:9","scenario":"POST with no Stripe-Signature header returns 200 and sets profiles.plan=pro for userA","fix":"Verify with stripe.webhooks.constructEvent on the raw body; return 400 on failure","useCase":"P3","class":"webhook-unverified"}'
# prints the id, e.g. F-007; the same fields also work as flags (--surface, --severity, --title, --location,
# --scenario, --fix, --use-case, --class, --evidence <path>...)
node "$F" set F-007 --status open --evidence .prodproof/evidence/F-007/verify.txt   # verifier only
node "$F" set F-007 --status withdrawn --reason "userB gets 404; could not reproduce" # verifier only
node "$F" set F-007 --status fixed      # fix phase, after red.txt and green.txt exist
node "$F" set F-007 --status accepted --reason "…"   # also: manual; both need --reason
```

Run `node "$F" --help` for the remaining flags. Quote the JSON with single quotes; if the text contains a single quote, write the JSON to a file in the scratch area and pass it with `--from "$(cat file)"`.

## Evidence files

Directory: `.prodproof/evidence/<id>/` (git-ignored). Order: run `add` (it prints the id), save the dumps under `.prodproof/evidence/<id>/`, and name those paths in your report. The verifier saves its own reproduction as `.prodproof/evidence/<id>/verify.txt` and attaches it with `set <id> --status open --evidence <path>`; a finding cannot become `open` without an evidence file on disk. Evidence gathered before any finding exists (`npm-audit.json`, Lighthouse reports) goes in `.prodproof/evidence/<surface>/`.

| File | Content |
|---|---|
| `<what>.txt` | A request/response dump (e.g. `anon-select.txt`, `userB-patch.txt`, `unsigned.txt`). |
| `<what>.png` | Screenshot when the defect is visual or the proof is on screen. |
| `db-before.txt`, `db-after.txt` | The affected row before and after, when the defect is a state change. |
| `probe.json` | Raw `--json` output of a probe script. |
| `red.txt`, `green.txt` | Fix phase only: the failing then passing test run. |

A good dump contains, in this order:

1. The date, the target `baseUrl`, and who the actor is (`anon`, `userA`, `userB`).
2. The exact command, runnable as written, with tokens replaced by a variable name (`$USERB_JWT`).
3. The status line, relevant response headers, and the body (trim to the rows that prove the point).
4. One line stating what a correct system would have returned.

Redaction is mandatory. Before saving, replace every secret, JWT, cookie value, API key, webhook secret and password with `<redacted:NAME>`. Keep only the key name. Keep real row ids of seeded test data (marker `prodproof-test`); never store real customer data. With curl, prefer `-s -i` and pass tokens through environment variables so they are not in the command text.

## Good and bad

Bad (no actor, no request, no result, no evidence; cannot be verified):

```json
{ "id":"F-003","surface":"auth","severity":"critical","title":"Possible IDOR in projects API",
  "location":"app/api","scenario":"An attacker might be able to access other users' projects",
  "evidence":[],"fix":"Add authorization","status":"candidate","class":"idor" }
```

Good:

```json
{ "id":"F-003","surface":"auth","severity":"critical","title":"GET /api/projects/[id] returns any user's project",
  "location":"app/api/projects/[id]/route.ts:12",
  "scenario":"As userB, GET /api/projects/<userA project id> returns 200 with userA's project body; expected 404",
  "evidence":[".prodproof/evidence/F-003/userB-get.txt"],
  "fix":"Scope the query: where id = params.id and owner_id = session user id; return 404 when no row",
  "status":"candidate","useCase":"D2","class":"idor-unscoped-query" }
```

## Rules

- One defect per finding. Five routes with the same missing check are one finding per route only if the fixes differ; otherwise one finding listing all locations in `scenario`, plus the shared `class`.
- "Nothing found" is not a finding. Record what you tried in `.prodproof/audit-coverage.json` under the surface's `tried` list.
- Never downgrade severity to get a phase to pass, and never promote your own candidate.
