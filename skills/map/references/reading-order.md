# Reading order for a Next.js app

Read this when you start the map phase and need to enumerate everything the app does before writing `.prodproof/app-map.md` and `.prodproof/use-cases.json`.

Read in this order. Each step tells you what the next one means. Take notes straight into the app-map sections named in brackets.

All commands run from the app root. They exclude `node_modules` and `.next`. If `rg` is missing, use the `grep -rn` form.

```bash
EX='--exclude-dir=node_modules --exclude-dir=.next --exclude-dir=.git --exclude-dir=dist'
SRC='--include=*.ts --include=*.tsx --include=*.js --include=*.jsx --include=*.mjs'
```

## 1. Conventions and intent  [Purpose, Audiences & roles]
```bash
ls AGENTS.md CLAUDE.md README.md docs 2>/dev/null
```

- `AGENTS.md` / `CLAUDE.md` are binding for the rest of the run (package manager, test runner, "read the bundled docs" notes for newer Next.js versions).
- README: what the app claims to do, who it is for. Treat claims as hypotheses; the code decides.

## 2. package.json  [External services]
```bash
cat package.json
cat .prodproof/stack.json
```

- Scripts: `dev`, `build`, `start`, `lint`, `typecheck`, `test`, `e2e`.
- Dependencies name the external services: `@supabase/*`, `mongodb`, `mongoose`, `@prisma/client`, `drizzle-orm`, `@clerk/*`, `next-auth`, `stripe`, `resend`, `@sendgrid/*`, `openai`, `@sentry/*`, `@upstash/*`.
- Next.js major version decides file conventions (see step 4).

## 3. Env files, by NAME only  [Env vars by environment]

Never print values. List names only.

```bash
ls -a | grep -E '^\.env'
for f in .env*; do echo "== $f"; grep -oE '^[A-Za-z_][A-Za-z0-9_]*' "$f" | sort -u; done
grep -rnoE $EX $SRC 'process\.env\.[A-Z0-9_]+' . | sed 's/.*process\.env\.//' | sort | uniq -c | sort -rn
grep -rn $EX $SRC -E 'process\.env\[|createEnv\(|z\.object\(' . | grep -i env
```

- Diff the two lists: names used in code but absent from every env file (will be empty at runtime), and names in env files never used.
- Flag every `NEXT_PUBLIC_*` name containing `SECRET`, `SERVICE`, `PRIVATE`, `TOKEN` or `KEY` that is not a documented publishable key.
- `.prodproof/keys.json` (from `verify-keys.mjs`) already classifies known keys; reuse it.

## 4. Middleware / proxy  [Routes — public vs private]
```bash
ls middleware.* src/middleware.* proxy.* src/proxy.* 2>/dev/null
```

- Newer Next.js versions rename `middleware` to `proxy`; check the installed version's docs if neither file exists where expected.
- Read the `matcher` config and the public-route list. Record which paths the middleware claims to protect. This is only a claim: server actions and route handlers must also check auth themselves. Note every route whose only protection is middleware.

## 5. Route tree  [Routes, Features]
```bash
# pages and layouts (App Router)
find app src/app -type f \( -name 'page.*' -o -name 'layout.*' -o -name 'loading.*' \
  -o -name 'error.*' -o -name 'not-found.*' -o -name 'global-error.*' \) 2>/dev/null | sort
# route handlers
find app src/app -type f -name 'route.*' 2>/dev/null | sort
# exported HTTP methods per handler
grep -rnE $EX 'export (async )?(function|const) (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)' app src/app 2>/dev/null
# Pages Router
find pages src/pages -type f 2>/dev/null | grep -vE '/_(app|document)\.' | sort
# metadata files
find app src/app -type f \( -name 'sitemap.*' -o -name 'robots.*' -o -name 'opengraph-image.*' -o -name 'manifest.*' \) 2>/dev/null
```

Turn file paths into URLs: drop `(group)` segments, keep `[param]`, `[...catchAll]`; `@slot` and `_private` folders are not URL segments.

For every page and handler record: URL, methods, public or private, which role may use it, what it reads and writes, and where the auth check is (file:line) or "none found".

## 6. Server actions  [Features, Routes]

Every exported function in a `"use server"` file, and every inline `"use server"` function, is a public POST endpoint regardless of where it is imported.

```bash
grep -rlE $EX $SRC "^['\"]use server['\"]" .
grep -rnE $EX $SRC "['\"]use server['\"]" .
# exports of each action file
for f in $(grep -rlE $EX $SRC "^['\"]use server['\"]" .); do echo "== $f"; grep -nE '^export ' "$f"; done
```

For each action record: name, file:line, arguments (which are client-controlled ids), auth check (authn), ownership check (authz), input validation (zod or none), tables written.

## 7. Data layer  [Data model]
```bash
# Supabase
ls supabase/migrations 2>/dev/null
grep -rniE 'create table' supabase/ 2>/dev/null
grep -rniE 'enable row level security|create policy|alter policy|security definer|grant ' supabase/ 2>/dev/null
grep -rnE $EX $SRC '\.from\(["'"'"'`][a-z_]+' . | sed -E 's/.*\.from\(.([a-z_]+).*/\1/' | sort | uniq -c
grep -rnE $EX $SRC 'storage\.from\(|\.rpc\(' .
grep -rnE $EX $SRC 'SERVICE_ROLE|createAdminClient|supabaseAdmin' .
# Prisma / Drizzle
find . -name 'schema.prisma' -not -path './node_modules/*'
grep -rnE $EX $SRC 'pgTable\(|mysqlTable\(|sqliteTable\(' .
# MongoDB / Mongoose
grep -rnE $EX $SRC 'new (mongoose\.)?Schema\(|mongoose\.model\(|models\.[A-Z]|\.collection\(["'"'"'`]' .
```

For every table or collection record:
- **Owner column**: the column that ties a row to a user or tenant (`user_id`, `owner_id`, `org_id`, `userId`). If there is none, write "none — shared" or "none — MISSING" and say which.
- RLS: enabled? Policies per command (select/insert/update/delete) and their `using` / `with check` expressions. `using (true)` is a note for the audit.
- Secret columns (tokens, hashes, Stripe ids, internal flags) readable through the same policy as the rest of the row.
- Which code paths use the service-role / admin client (they bypass RLS).
- Tables referenced in code but not in migrations, and the reverse.
- Mongo: which queries filter by the owner field and which do not; indexes declared.

## 8. Auth config  [Audiences & roles]
```bash
grep -rnE $EX $SRC 'clerkMiddleware|auth\(\)|currentUser\(|auth\.protect' . | head -50
grep -rnE $EX $SRC 'NextAuth\(|authOptions|getServerSession|providers:' .
grep -rnE $EX $SRC 'auth\.getUser\(|auth\.getSession\(|getClaims\(' . | head -50
grep -rniE $EX $SRC "role|isAdmin|is_admin|admin" . | grep -vi aria | head -50
grep -rnE $EX $SRC 'redirect\(|redirectTo|callbackUrl|returnTo|next=' . | head -50
```

Record: provider, sign-in methods, whether email verification is required, how roles are stored and checked, the shared helper (`requireUser` or similar) if one exists, and every place a redirect target comes from user input.

## 9. Stripe  [Plans & limits, External services]
```bash
grep -rnE $EX $SRC 'stripe\.[a-zA-Z]+\.[a-zA-Z]+\.?[a-zA-Z]*\(' .
grep -rnE $EX $SRC 'constructEvent|stripe-signature|WEBHOOK_SECRET' .
grep -rnE $EX $SRC "case ['\"][a-z_]+\.[a-z_.]+['\"]|event\.type" .
grep -rnE $EX $SRC 'price_[A-Za-z0-9]+|PRICE_ID|priceId' .
grep -rniE $EX $SRC 'plan|tier|limit|quota|isPro|is_pro|subscription' . | head -60
```

Record: products/prices and where the price id comes from (server allowlist or client), the webhook route, which event types are handled, where entitlement is granted (webhook or success page), which column stores the plan, and every limit enforced per plan with file:line.

## 10. Other webhooks, emails, crons  [External services, Routes]
```bash
find . -path ./node_modules -prune -o -path ./.next -prune -o -type f -path '*webhook*' -print
grep -rnE $EX $SRC 'resend\.|sgMail|sendgrid|nodemailer|postmark|emails\.send' .
cat vercel.json 2>/dev/null
grep -rnE $EX $SRC 'CRON_SECRET|x-vercel-cron' .
```

Record each webhook (sender, verification), each email (trigger, recipient), and each cron (path, schedule, how it authenticates the caller).

## 11. next.config and deploy config  [Live facts checked]
```bash
cat next.config.* vercel.json 2>/dev/null
grep -rnE $EX $SRC 'maxDuration|runtime ?=|dynamic ?=|revalidate ?=|unstable_cache|"use cache"' .
```

Record headers, redirects, rewrites, image domains, `maxDuration`, caching directives on user-specific pages.

## 12. Skim the running app (optional but cheap)
With the target from `.prodproof/target.json` running, load the landing page, sign-in page and one private route unauthenticated. Record what actually happened under **Live facts checked** with the command used. Only facts you observed go there.

## From inventory to use cases

Write `.prodproof/use-cases.json`. One capital letter + number per case:

| Letter | Category | Source in the inventory |
|---|---|---|
| A | `auth` | sign-up, sign-in, sign-out, reset, verification, every private route when anonymous |
| C | `core` | each feature: the happy path of every page and server action |
| D | `security` | each table with an owner column and each action taking an id: user B against user A's rows; role escalation; invalid input |
| P | `payments` | checkout, each webhook event handled, each plan limit, cancel, payment failure |
| R | `responsive` | key journeys at 390 and 1280 px, accessibility |
| E | `errors` | empty states, not-found, upstream failure, validation messages |
| S | `seo` | public routes: metadata, sitemap, robots, noindex on private routes |

```json
{ "app": "acme", "cases": [
  { "id": "D2", "category": "security", "title": "User B cannot read User A's invoices",
    "actor": "signed-in user", "preconditions": ["two users exist", "user A has an invoice"],
    "steps": ["sign in as B", "request A's invoice by id"],
    "expect": { "ui": "404 or redirect", "data": "no rows returned; nothing written" },
    "tests": ["e2e/D2-invoice-isolation.spec.ts"] } ] }
```

Rules:
- `expect.data` is mandatory in practice: state the rows created, changed or left untouched. "Nothing written" is a valid expectation.
- One D case per (owner-scoped resource × read / write) at minimum. Use `userA` and `userB` as the role names.
- `tests` lists the path the test phase will create; leave the planned path, the test phase fills it in.
- The contract needs at least 5 cases including one each of `auth`, `core`, `security`. A real app has dozens.

## Completeness check

Before finishing, prove the map covers the code:

```bash
find app src/app -type f \( -name 'page.*' -o -name 'route.*' \) 2>/dev/null | wc -l
grep -rlE $EX $SRC "^['\"]use server['\"]" . | wc -l
```

- Every page, route handler and exported server action appears in the Routes or Features section of `app-map.md`, by path.
- Every table and collection appears in Data model with an Owner value.
- Every route handler and server action that writes data is covered by at least one use case.
- Every env name used in code appears in Env vars by environment.
- List anything you could not classify under an "Unknown" heading rather than leaving it out.
