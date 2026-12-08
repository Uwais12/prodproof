# App map — {{app}}

<!-- Written by the map phase to .prodproof/app-map.md. Replace every {{placeholder}}.
     Cite file paths (path:line) for anything a reader may want to check.
     Env vars and keys are listed by NAME only. Never write a secret value here.
     If something is unknown, write "unknown" and say what you looked at. Do not guess. -->

Generated: {{date}} · Commit: {{sha}} · Stack: {{framework}} {{version}}, {{db}}, {{auth}}, {{payments}}, {{host}}

## Purpose

<!-- Two or three sentences: what the app does, for whom, and how it makes money.
     Based on the code, not only the README. Note where the two disagree. -->

{{purpose}}

## Audiences & roles

<!-- One row per role, including anonymous visitors and admins.
     "How decided" = where the role is stored and checked (column, claim, metadata) with file:line. -->

| Role | Who they are | What they can do | How decided |
|---|---|---|---|
| anonymous | {{who}} | {{capabilities}} | no session |
| user | {{who}} | {{capabilities}} | {{where_checked}} |
| admin | {{who}} | {{capabilities}} | {{where_checked}} |

## Features

<!-- One row per user-visible feature. Entry points are routes and server actions by path.
     "Use cases" lists ids from .prodproof/use-cases.json. -->

| Feature | Entry points (routes, server actions) | Reads | Writes | Use cases |
|---|---|---|---|---|
| {{feature}} | {{paths}} | {{tables}} | {{tables}} | {{ids}} |

## Data model

<!-- One row per table or collection, including storage buckets.
     Owner = the column or field that ties a row to a user or tenant (user_id, org_id).
     If there is none, write "none — shared" (intended) or "none — MISSING" (rows are user data but unscoped).
     Access rule = RLS policies per command with their expressions, or for MongoDB the query filter the code relies on.
     Sensitive = columns that must never reach another user or the client. -->

| Table / collection | Owner | Access rule | Written by | Sensitive columns | Defined in |
|---|---|---|---|---|---|
| {{table}} | {{owner_column}} | {{rls_or_filter}} | {{actions}} | {{columns}} | {{file:line}} |

Service-role / admin client used in: {{paths_or_none}}

State machines: see `.prodproof/state-machines.json` ({{machine_names}}).

## External services

<!-- One row per third party: database host, auth, payments, email, AI, storage, analytics, error tracking.
     Inbound = webhooks they send us (route + how verified). -->

| Service | Used for | Called from | Inbound (webhooks) | Mode in this run |
|---|---|---|---|---|
| {{service}} | {{purpose}} | {{paths}} | {{route_and_verification}} | {{test_or_local}} |

Crons: {{path_schedule_auth_or_none}}

## Env vars by environment

<!-- Names only. "set" / "missing" / "unknown" per environment; never values.
     Client-exposed = NEXT_PUBLIC_* or otherwise shipped to the browser.
     Preview and production must not share database or payment keys; note it when you cannot tell. -->

| Name | Used in | Client-exposed | Local | Preview | Production | Notes |
|---|---|---|---|---|---|---|
| {{NAME}} | {{paths}} | {{yes_no}} | {{set_missing}} | {{set_missing_unknown}} | {{set_missing_unknown}} | {{notes}} |

Used in code but defined nowhere: {{names_or_none}}
Defined but never used: {{names_or_none}}

## Routes — public vs private

<!-- Every page, route handler and server action appears here exactly once.
     Protection = where the auth check lives (file:line): handler, layout, middleware only, or none. -->

### Public

| Route | Kind (page / handler / action) | Methods | Purpose | Indexable |
|---|---|---|---|---|
| {{route}} | {{kind}} | {{methods}} | {{purpose}} | {{yes_no}} |

### Private

| Route | Kind | Methods | Role required | Protection (file:line) | Ownership check |
|---|---|---|---|---|---|
| {{route}} | {{kind}} | {{methods}} | {{role}} | {{where}} | {{where_or_none}} |

### Unknown

<!-- Anything you could not classify. Empty is the goal; omitted is not allowed. -->

- {{route_and_why}}

## Plans & limits

<!-- One row per plan. Limits as enforced in code (file:line), and as advertised on the pricing page.
     Note every mismatch between the two. Price ids by name or env var, not secret values. -->

| Plan | Price | Stripe price (source) | Limits advertised | Limits enforced (file:line) | Entitlement stored in |
|---|---|---|---|---|---|
| {{plan}} | {{price}} | {{env_or_constant}} | {{limits}} | {{limits_and_where}} | {{table.column}} |

Entitlement is granted by: {{webhook_event_or_other}} at {{file:line}}

## Live facts checked

<!-- Only things observed against the running target in this run, with the command or step used.
     This separates what was read from what was seen. -->

| Fact | How checked | Result |
|---|---|---|
| App boots and serves / | `curl -s -o /dev/null -w '%{http_code}' {{baseUrl}}/` | {{result}} |
| Private route when anonymous | `curl -sI {{baseUrl}}{{private_route}}` | {{result}} |
| {{fact}} | {{command}} | {{result}} |
