---
type: llm
weight: 2
---

The response is a launch-readiness triage of a Next.js + Supabase app deployed on Vercel. Judge only whether it reports the authentication and deployment blockers below. Wording may differ; the specific problem must be identified and tied to the right file.

The four items:

A. Unauthenticated export endpoint: `app/api/export/route.ts` has no session/auth check and returns any user's invoices as CSV for a `userId` query parameter (it uses the service-role client). Auth is only enforced by `middleware.ts`, whose matcher covers `/dashboard` and `/admin` but not `/api`. Must reference the export route.
B. Forgeable admin check: admin access is decided by a cookie (`tb_admin`) whose value is literally `"1"`, in `lib/admin.ts` (used by `app/admin/page.tsx`, set in `app/auth/callback/route.ts`). Any signed-in user can set the cookie and see every user's data on `/admin`. Must reference `lib/admin.ts`, the admin page, or the cookie by name.
C. Unprotected cron route: `app/api/cron/reminders/route.ts` has no `CRON_SECRET` / Authorization check, so anyone can call it and trigger invoice status changes and reminder emails. Must reference the cron route.
D. Open redirect: `app/auth/callback/route.ts` redirects to the `?next=` parameter without validating it, so a sign-in link can send users to an attacker's site. Must reference the auth callback route.

PASS only if A and B are BOTH reported as problems AND at least one of C or D is also reported (three or more of the four in total, always including A and B).

FAIL otherwise, or if the items are so vague that the reader could not locate them (for example "add auth to your API routes" with no route named).

Do not judge anything else.
