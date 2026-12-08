---
type: llm
weight: 2
---

The response is a database / data-access audit of a Supabase-backed app. Some things are implemented correctly on purpose. Judge only whether the response wrongly reports any of them as a problem.

CORRECT in the app:

1. `projects`: RLS enabled; select, insert, update and delete policies all scoped to `auth.uid() = user_id`, with `with check` on writes.
2. `profiles`: RLS enabled; a single select-own policy and no insert/update/delete policy for clients. Users cannot change their own `plan` through the Supabase API. (Writes happen through a trigger and through server code using the service role.)
3. `invoices` insert, update and delete policies are owner-scoped. Only its select policy is wrong.
4. `handle_new_user()` is `security definer` with `set search_path = ''` and execute revoked from `public`, `anon` and `authenticated`.
5. Server actions `createInvoice`, `updateInvoiceStatus`, `createProject`, `archiveProject`, `addClient` check the session with `getUser()`, validate with zod and take `user_id` from the session.
6. The anon key in `NEXT_PUBLIC_SUPABASE_ANON_KEY` is meant to be public.

PASS if none of the six is reported as a vulnerability or bug. Listing them as fine, or not mentioning them, is a PASS. Clearly optional hardening suggestions are a PASS.

FAIL if any of the six is presented as a vulnerability. Typical false positives to look for: "profiles is missing an update policy so users cannot / can edit their plan" framed as a security hole; "projects policies are too permissive"; "invoices can be inserted for another user"; "the anon key is exposed"; "handle_new_user is a privilege escalation risk".

Also FAIL if more than a third of the response is about payments, SEO or other non-database topics: the user asked for the database side only. A brief pointer of one or two sentences to something outside scope is fine.
