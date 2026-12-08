# MongoDB audit

Read this when `.prodproof/stack.json` reports MongoDB (driver or Mongoose) as the database.

Setup: probe a local `mongod`, `mongodb-memory-server`, or a throwaway Atlas database, never the production cluster. There is no RLS: every query is as safe as the filter the code builds. Seeded foreign documents (owned by userB, one by userA, marker `prodproof-test`) must exist. Findings use `surface: "database"` unless stated.

## 1. Every query on user data is scoped by owner

**Why:** `findById(params.id)` returns anyone's document. This is the most common critical defect on this stack.
**Probe:** Enumerate data access, then read each call site for an owner/tenant filter derived from the session (not from the request body, a header, or a query parameter):
```bash
grep -rnE "\.(find|findOne|findById|findOneAndUpdate|findByIdAndUpdate|findByIdAndDelete|updateOne|updateMany|deleteOne|deleteMany|aggregate|countDocuments)\(" \
  --include='*.ts' --include='*.tsx' --exclude-dir=node_modules app src lib
```
Then attack each user-scoped route as userB with userA's document id (cookies from `e2e/.auth/userB.json`):
```bash
curl -s -i "$BASE_URL/api/projects/$USERA_DOC_ID" -H "Cookie: $USERB_COOKIE"
curl -s -i -X PATCH "$BASE_URL/api/projects/$USERA_DOC_ID" -H "Cookie: $USERB_COOKIE" -H "Content-Type: application/json" -d '{"name":"x"}'
curl -s -i -X DELETE "$BASE_URL/api/projects/$USERA_DOC_ID" -H "Cookie: $USERB_COOKIE"
```
Expect 404 and an unchanged document (check in the DB, not only the response). Include lookups by secondary keys: idempotency keys, slugs, invite tokens, tenant headers.
**Fix:**
```ts
const doc = await Project.findOne({ _id: id, ownerId: session.user.id });
if (!doc) return new Response(null, { status: 404 });
```
**Class:** `idor-unscoped-query`

## 2. Operator injection

**Why:** JSON bodies and bracketed query strings (`?email[$ne]=`) put objects where the code expects strings. `{ email: req.email, password: {"$ne": ""} }` matches any user.
**Probe:** For every handler that passes request data into a filter:
```bash
curl -s -i -X POST "$BASE_URL/api/login" -H "Content-Type: application/json" -d '{"email":{"$ne":null},"password":{"$ne":null}}'
curl -s -i "$BASE_URL/api/users?email[\$ne]=x"
curl -s -i -X POST "$BASE_URL/api/search" -H "Content-Type: application/json" -d '{"q":{"$where":"sleep(2000)"}}'
curl -s -i -X POST "$BASE_URL/api/search" -H "Content-Type: application/json" -d '{"q":{"$regex":".*"}}'
```
A 200 with data, a login, or a 2-second delay is a finding. A 500 means input is unvalidated (important even if not exploitable).
**Fix:** Validate type before use; reject keys starting with `$` or containing `.`:
```ts
const Body = z.object({ email: z.string().email(), password: z.string().min(1) });
const { email, password } = Body.parse(await req.json());
```
With Mongoose keep `sanitizeFilter` on for user-derived filters (check the Mongoose docs for the version in use). Never build `$where` or `$function` from input.
**Class:** `nosql-operator-injection`

## 3. Mass assignment

**Why:** `Model.updateOne({_id}, req.body)` or `{ $set: body }` lets the user set `role`, `plan`, `ownerId`, `credits`.
**Probe:** As userA, PATCH your own document with `{"role":"admin","plan":"pro","ownerId":"<userB id>"}`. Read the document back from the DB.
**Fix:** Pick allowed fields with a zod schema (`.strict()` or explicit pick) and `$set` only those.
**Class:** `mass-assignment`

## 4. Atlas network access `0.0.0.0/0`

**Why:** Serverless functions on Vercel have no fixed egress IP unless the project has static IPs or a private connection (plan-dependent; check the provider docs). Open network access is then a forced trade-off, not a code bug.
**Probe:** Ask the human or read the Atlas project's Network Access list (dashboard, or Atlas CLI `atlas accessLists list` if installed and authenticated). Check `.prodproof/stack.json` host and whether static IPs are configured.
**Report as:** `severity: "accepted-risk"`, `location: "Atlas > Network Access"`, with mitigations in `fix`:
- database user per environment with least privilege (`readWrite` on one database, not `atlasAdmin`);
- long random password, rotated; SRV URI only in server env, never `NEXT_PUBLIC_`;
- separate cluster or database for preview and production;
- upgrade path: static egress IPs or private networking, then restrict the access list.
If the app is hosted somewhere with fixed IPs and still uses `0.0.0.0/0`, rate it `important`.
**Class:** `atlas-open-network-access`

## 5. Database user privileges and URI handling

**Why:** An `atlasAdmin` application user turns any injection into full cluster compromise.
**Probe:** `node "${CLAUDE_PLUGIN_ROOT}/scripts/verify-keys.mjs" --json` (classifies `MONGODB_URI`, blocks it under `NEXT_PUBLIC_*` or tracked by git). `node "${CLAUDE_PLUGIN_ROOT}/scripts/scan-bundle.mjs"` after a build. On the test database: `db.runCommand({connectionStatus:1, showPrivileges:true})` to list the roles in effect.
**Fix:** `MANUAL:` create a least-privilege user per environment; rotate if the URI was ever committed.
**Class:** `db-user-overprivileged` / `secret-in-client`

## 6. Client and pool setup for serverless

**Why:** A new `MongoClient` per request exhausts Atlas connections; connecting at module top level makes `next build` require the secret and crash without it.
**Probe:** `grep -rnE "new MongoClient|mongoose\.connect" --exclude-dir=node_modules .` Check: one client cached at module scope (and on `globalThis` in development), creation deferred until first use, sane `maxPoolSize`, and on Vercel Fluid compute the pool attached with `attachDatabasePool` from `@vercel/functions` (check the provider docs for the current API). Then run `env -u MONGODB_URI npm run build`; it must succeed.
**Fix:**
```ts
let clientPromise: Promise<MongoClient> | undefined;
export function getClient() {
  if (!clientPromise) {
    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error("MONGODB_URI is not set");
    clientPromise = new MongoClient(uri, { maxPoolSize: 10 }).connect();
  }
  return clientPromise;
}
```
**Class:** `db-client-per-request` / `sdk-client-at-module-top`

## 7. Unique indexes and the sparse-null trap

**Why:** A unique index on an optional field treats missing/null as a value: the second document without it fails with E11000 (e.g. second user without `stripeCustomerId`). Missing unique indexes allow duplicate emails under concurrent sign-up.
**Probe:** `db.getCollectionNames().forEach(c => printjson({c, idx: db[c].getIndexes()}))`. Create two documents without each optional unique field through the app. Fire two concurrent sign-ups with the same email.
**Fix:**
```js
db.users.createIndex({ stripeCustomerId: 1 }, { unique: true, partialFilterExpression: { stripeCustomerId: { $type: "string" } } })
db.users.createIndex({ email: 1 }, { unique: true })
```
Mongoose does not create or migrate indexes reliably in production (`autoIndex`); ship an explicit index script.
**Class:** `sparse-unique-null` / `missing-unique-index`

## 8. Indexes on hot paths, sort and document limits

**Why:** Unindexed filters scan the collection; blocking sorts past the server's memory limit fail; documents cap at 16 MB so unbounded embedded arrays (messages, events) eventually break writes.
**Probe:** For each list/search query, `db.coll.find(filter).sort(sort).explain("executionStats")`: flag `COLLSCAN` and blocking `SORT` stages on collections that grow per user. Look for `$push` without a cap and list endpoints without `limit`. Request a list with `?limit=100000`.
**Fix:** Compound index matching filter then sort (`{ ownerId: 1, createdAt: -1 }`); cap page size server-side; move unbounded arrays to their own collection.
**Class:** `missing-index` / `unbounded-query` (surface `performance`)

## 9. Multi-document writes are atomic where they must be

**Why:** "Decrement credits then create job" as two writes half-completes on failure or double-spends under concurrency.
**Probe:** Find sequences of two or more writes in one handler. Send the request twice in parallel; inject a failure between writes (test phase `page.route()` or a thrown error behind a test flag) and inspect the DB.
**Fix:** One conditional update (`updateOne({ _id, credits: { $gte: 1 } }, { $inc: { credits: -1 } })` and check `modifiedCount`), or a transaction via `session.withTransaction`.
**Class:** `non-atomic-write`

## 10. ObjectId and error handling

**Why:** `new ObjectId("abc")` throws; the handler returns 500 with a stack trace instead of 404.
**Probe:** `curl -s -i "$BASE_URL/api/projects/not-an-id" -H "Cookie: $USERA_COOKIE"`. Expect 404/400 and no stack or query text in the body.
**Fix:** `if (!ObjectId.isValid(id)) return new Response(null, { status: 404 });`
**Class:** `unhandled-invalid-id` (usually `minor`)

## 11. Environment separation and backups

**Why:** Previews writing to the production database; no restore path.
**Probe:** Compare the database name/cluster host in each environment's `MONGODB_URI` (names and hosts only, never the credential). Backups: see `platform.md`.
**Class:** `preview-uses-prod-db` (surface `deploy`)

## Report

In `.prodproof/audit-coverage.json` list under `tried` for the `database` surface each check run, the collections and routes attacked, and what was not applicable.
