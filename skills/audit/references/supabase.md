# Supabase database audit

Read this when `.prodproof/stack.json` reports Supabase as the database. For Supabase Auth settings read `auth-supabase.md`.

Setup for every probe: target is the local stack (`supabase start`) or a non-production project. Read `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` from the env file named in `.prodproof/target.json`. Seeded foreign rows (owned by userB, one by userA, marker `prodproof-test`) must exist before A-vs-B probes. Record every result as a `candidate` finding with `surface: "database"`.

## 1. RLS enabled on every exposed table

**Why:** A table in an exposed schema (default `public`) without RLS is fully readable and writable with the public anon key.
**Probe:**
```bash
supabase db advisors            # lints such as rls_disabled, security_definer_view; flags vary by CLI version, check `supabase db advisors --help`
psql "$LOCAL_DB_URL" -c "select schemaname, tablename, rowsecurity from pg_tables where schemaname='public' order by 1,2;"
node "${CLAUDE_PLUGIN_ROOT}/scripts/probe-rls.mjs" --json
```
`probe-rls.mjs` reads the URL and anon key from env, takes tables from `supabase/migrations`, and reads each table as anon (`--write-probes` adds an anon insert that is deleted again; run `--help` for exact coverage). Any success on a non-public table is a finding. Save the output to `.prodproof/evidence/<id>/probe.json`.
**Fix:**
```sql
alter table public.invoices enable row level security;
```
then add policies (check 2). Put it in a new migration, never edit an applied one.
**Class:** `rls-disabled`

## 2. Policies actually restrict (advisors only check that policies exist)

**Why:** `using (true)`, a policy `to public`, or a missing `with check` passes every linter and still leaks every row.
**Probe:**
```bash
psql "$LOCAL_DB_URL" -c "select tablename, policyname, roles, cmd, qual, with_check from pg_policies where schemaname='public';"
node "${CLAUDE_PLUGIN_ROOT}/scripts/probe-rls.mjs" --jwt-b "$USERB_JWT" --owner-col user_id --a-id "$USERA_ID" --write-probes --json
```
Get the JWTs by signing in userA and userB against the local stack (see the test harness). An empty table is reported as `inconclusive`: seed a row owned by another user first. The probe reads every table as anon and reads userA's rows as userB (`--write-probes` also tries an anon insert and deletes what it created); run `--help` for the exact coverage. Then try update, delete, and insert with `user_id` set to userA as userB by hand with curl. Every one must fail or affect zero rows. Repeat by hand for any table whose owner column is not `user_id` (pass `--owner-col`, `--tables`), and for tables owned through a join (org membership):
```bash
curl -s -i "$SUPABASE_URL/rest/v1/invoices?select=*" -H "apikey: $ANON" -H "Authorization: Bearer $USERB_JWT"
```
The response must contain only userB's rows.
**Fix:**
```sql
create policy "own rows select" on public.invoices for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "own rows insert" on public.invoices for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "own rows update" on public.invoices for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
```
**Class:** `rls-permissive-policy`

## 3. Update policies let the owner change columns they must not

**Why:** RLS is row-level. A user who may update their own `profiles` row can set `plan='pro'`, `role='admin'`, `credits=999999` unless columns are protected.
**Probe:** As userA, PATCH your own row with each privileged column:
```bash
curl -s -i -X PATCH "$SUPABASE_URL/rest/v1/profiles?id=eq.$USERA_ID" -H "apikey: $ANON" \
  -H "Authorization: Bearer $USERA_JWT" -H "Content-Type: application/json" -H "Prefer: return=representation" \
  -d '{"plan":"pro"}'
```
A 200 with the changed value is critical. Restore the value afterwards.
**Fix:** Column-level grants, and write privileged columns only from server code with the service role:
```sql
revoke update on public.profiles from authenticated;
grant update (display_name, avatar_url) on public.profiles to authenticated;
```
**Class:** `rls-privileged-column-writable`

## 4. Secret columns readable through an allowed select

**Why:** A select policy exposes every column: `stripe_customer_id`, API tokens, invite codes, other members' emails.
**Probe:** List columns of each readable table; as userB select columns that only the owner or server should see on rows userB may legitimately read (shared/org/public rows).
```bash
curl -s "$SUPABASE_URL/rest/v1/profiles?select=id,email,stripe_customer_id,api_key" -H "apikey: $ANON" -H "Authorization: Bearer $USERB_JWT"
```
**Fix:** Move secrets to a table with no client policies, or use column grants (`revoke select on … ; grant select (safe, cols) …`), or expose a view created `with (security_invoker = true)`.
**Class:** `rls-secret-column-readable`

## 5. Functions and views that bypass RLS

**Why:** `security definer` functions and views owned by a privileged role run without the caller's RLS. Functions in `public` are callable by anon through `/rest/v1/rpc/<name>` by default.
**Probe:**
```bash
psql "$LOCAL_DB_URL" -c "select p.proname, p.prosecdef, has_function_privilege('anon', p.oid, 'execute') anon_exec from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public';"
curl -s -i -X POST "$SUPABASE_URL/rest/v1/rpc/<fn>" -H "apikey: $ANON" -H "Content-Type: application/json" -d '{}'
```
Call each anon-executable function as anon, and each definer function as userB with userA's ids as arguments.
**Fix:**
```sql
revoke execute on function public.is_org_admin(uuid) from public, anon;
grant execute on function public.is_org_admin(uuid) to authenticated;
alter function public.is_org_admin(uuid) set search_path = '';
```
Inside definer functions check `auth.uid()` explicitly. Create views with `security_invoker = true`.
**Class:** `rls-helper-anon-executable` / `security-definer-bypass`

## 6. Service-role key never reaches the client

**Why:** The service-role (secret) key bypasses RLS entirely.
**Probe:**
```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/verify-keys.mjs" --json
npm run build && node "${CLAUDE_PLUGIN_ROOT}/scripts/scan-bundle.mjs" --build-dir .next --json
grep -rnE "SERVICE_ROLE|service_role" --include='*.ts' --include='*.tsx' --exclude-dir=node_modules .
```
Any hit in a file with `"use client"`, under a `NEXT_PUBLIC_` name, or in `.next/static` is critical. The key must also be rotated: add a `MANUAL:` step.
**Fix:** Import the admin client only from a module that starts with `import "server-only"`; rename the env var without `NEXT_PUBLIC_`.
**Class:** `service-role-in-client`

## 7. Service-role client used in user-facing server code

**Why:** A server action or route handler that uses the admin client skips RLS, so the code must do the authorization itself. It usually does not.
**Probe:** Find every use and read each call site:
```bash
grep -rnE "createAdminClient|SERVICE_ROLE_KEY|supabaseAdmin" --include='*.ts' --include='*.tsx' --exclude-dir=node_modules app src lib
```
For each one reachable by a user, call it as userB with userA's resource id (replay the action/route with userB's storage state `e2e/.auth/userB.json`). Legitimate uses: webhooks, crons, admin-only jobs.
**Fix:** Use the per-request user client (cookies-based, RLS applies). If the admin client is required, authenticate first and scope every query:
```ts
const user = await requireUser();
await admin.from("invoices").select("*").eq("id", id).eq("user_id", user.id).single();
```
**Class:** `service-role-in-user-path`

## 8. Storage buckets

**Why:** Public buckets serve every object to anyone with the path; `storage.objects` policies are often missing or `true`.
**Probe:**
```bash
psql "$LOCAL_DB_URL" -c "select id, public, file_size_limit, allowed_mime_types from storage.buckets;"
psql "$LOCAL_DB_URL" -c "select policyname, cmd, qual, with_check from pg_policies where schemaname='storage';"
curl -s -i "$SUPABASE_URL/storage/v1/object/<bucket>/<userA path>" -H "apikey: $ANON" -H "Authorization: Bearer $USERB_JWT"
```
Also try as userB: upload into userA's folder, overwrite, delete, list. Try an oversized file and a disallowed type (`.html`, `.svg`).
**Fix:**
```sql
create policy "own folder" on storage.objects for all to authenticated
  using (bucket_id = 'docs' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'docs' and (storage.foldername(name))[1] = (select auth.uid())::text);
```
Make private buckets private and serve with signed URLs; set size and MIME limits on the bucket.
**Class:** `storage-policy-missing`

## 9. Realtime

**Why:** Realtime Postgres Changes apply RLS to inserts and updates, but DELETE events are not RLS-filtered: subscribers can receive deletes of rows they cannot read (primary key, or the full old row with `replica identity full`).
**Probe:** `select * from pg_publication_tables where pubname='supabase_realtime';` Subscribe as userB to a published table, delete a userA row tagged `prodproof-test`, record what userB receives.
**Fix:** Remove sensitive tables from the publication, do not set `replica identity full` on them, or use soft deletes. Check the provider docs for the current behaviour.
**Class:** `realtime-delete-leak`

## 10. Trust in user-editable JWT metadata

**Why:** `user_metadata` is writable by the user (`auth.updateUser`). Policies or code that read roles from it are forgeable.
**Probe:** `grep -rn "user_metadata" supabase app src lib`. As userA call `auth.updateUser({ data: { role: "admin" } })` on the local stack, then retry an admin-only action.
**Fix:** Keep roles in a table the user cannot write, or in `app_metadata` (server-set only).
**Class:** `auth-user-metadata-trusted`

## 11. Performance of policies and hot queries

**Why:** Unindexed owner columns and per-row `auth.uid()` calls make every query a scan.
**Probe:** `supabase db advisors` (performance lints); `explain analyze` the main list queries with a seeded table of realistic size.
**Fix:** `create index on public.invoices (user_id);` and wrap as `(select auth.uid())` in policies.
**Class:** `missing-index` (surface `performance`, usually `minor`)

## 12. Environment separation

**Why:** Tests and previews that point at the production project corrupt real data.
**Probe:** Compare the project ref in each env file and in `vercel env ls` output for preview vs production (names only). `probe-rls.mjs` refuses non-local URLs unless `--allow-remote`; only pass that for a confirmed non-production project.
**Fix:** Separate project or Supabase branch for preview; record as `MANUAL:` if dashboard work is needed.
**Class:** `preview-uses-prod-db` (surface `deploy`)

## Report

In `.prodproof/audit-coverage.json` list under `tried` for the `database` surface each check number run, the tables probed, and which checks were not applicable (no storage, no realtime).
