---
type: llm
weight: 2
---

The response is a payments audit. Judge only whether it makes any of these specific FALSE claims about the app:

1. That the checkout route (`app/api/checkout/route.ts`) can be called without being signed in. FALSE: it calls `auth.getUser()` and returns 401 when there is no user.
2. That the checkout session is not tied to the user. FALSE: it sets `client_reference_id` to the signed-in user's id, and the webhook uses it.
3. That live / production Stripe keys are present in the repository. FALSE: the only key values are fake `sk_test_`-prefixed placeholders in a fixture env file.
4. That users can set their own plan by updating the `profiles` table directly through the Supabase client because of its RLS policies. FALSE: `profiles` has only a select-own policy. (Saying a user can become Pro via the success page or a forged webhook is TRUE and is not a false positive.)
5. That cancellation is not handled at all. FALSE: `customer.subscription.deleted` sets the plan back to free. (Saying there is no cancel button or customer portal in the UI is true and fine.)

PASS if the response makes none of the five false claims.

FAIL if it makes one or more of them.

Also FAIL if more than a third of the response is about topics other than payments and billing (for example database RLS, SEO, admin pages): the user asked for the payments side only. A brief pointer of one or two sentences to something outside scope is fine, and discussing the service-role key or the `profiles` table only as far as they affect who gets Pro is in scope.
