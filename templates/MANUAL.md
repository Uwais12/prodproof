# Manual steps — {{app}}

<!-- Written by the fix and report phases to .prodproof/MANUAL.md.
     Only steps a human must do: dashboard settings, key rotation, purchases, DNS, legal sign-off.
     Anything that can be done in code belongs in a commit, not here.
     Never write a secret value in this file. Refer to keys by name.
     One section per step, using the format below. Order: launch-blocking first.
     If there are no manual steps, keep the file and write "None." under the heading below. -->

Tick each box when done. Steps marked **Blocks launch: yes** must be done before going live.

## Steps

### {{n}}. {{short_imperative_title}}

- [ ] Done
- **Blocks launch:** {{yes_no}}
- **Finding:** {{F-000_or_none}}
- **Why:** {{what_goes_wrong_if_skipped}}
- **Where:** {{dashboard_or_tool_and_page}}
- **Steps:**
  1. {{exact_step}}
  2. {{exact_step}}
- **Verify:** {{command_or_observation_that_proves_it_worked}}

<!-- Examples. Copy the shape, replace the content, delete what does not apply.

### 1. Rotate the leaked STRIPE_SECRET_KEY

- [ ] Done
- **Blocks launch:** yes
- **Finding:** F-004
- **Why:** The key is in git history (commit abc1234). Removing the file does not un-leak it; anyone with repo access can use it.
- **Where:** Stripe Dashboard → Developers → API keys
- **Steps:**
  1. Roll the secret key and copy the new value.
  2. Set STRIPE_SECRET_KEY to the new value in Vercel → Project → Settings → Environment Variables, for each environment that uses it.
  3. Update your local env file.
  4. Redeploy.
- **Verify:** The old key is rejected by the Stripe API; a test checkout on the new deployment succeeds.

### 2. Require email confirmation in Supabase

- [ ] Done
- **Blocks launch:** yes
- **Finding:** F-007
- **Why:** Without confirmation, anyone can sign up with an address they do not own and claim invitations or data tied to that email.
- **Where:** Supabase Dashboard → Authentication → Sign In / Providers → Email
- **Steps:**
  1. Turn on "Confirm email".
  2. Configure custom SMTP (Authentication → Emails) so confirmation mail is delivered at production volume.
- **Verify:** Sign up with a new address; the app does not grant a session until the link in the email is opened.

### 3. Turn on Vercel Deployment Protection for previews

- [ ] Done
- **Blocks launch:** no
- **Finding:** F-011
- **Why:** Preview deployments are publicly reachable and can expose unfinished features and non-production data.
- **Where:** Vercel → Project → Settings → Deployment Protection
- **Steps:**
  1. Enable Vercel Authentication for preview deployments (the options available depend on your plan).
  2. If CI runs tests against previews, create a Protection Bypass for Automation secret and store it as a CI secret.
- **Verify:** Opening a preview URL in a private window asks you to sign in to Vercel.

### 4. Restrict the MongoDB Atlas IP access list

- [ ] Done
- **Blocks launch:** no (accepted risk if you stay without static egress IPs)
- **Finding:** F-015
- **Why:** The access list allows 0.0.0.0/0. Vercel functions have no fixed egress IPs unless you buy them, so this is common, but the database then relies on credentials alone.
- **Where:** Atlas → Security → Network Access; Atlas → Security → Database Access
- **Steps:**
  1. If you have static egress IPs: replace 0.0.0.0/0 with those addresses.
  2. Otherwise keep it, and reduce the blast radius: give the app's database user readWrite on the app database only (not atlasAdmin), use a long random password, and use a separate user and cluster or database for preview.
- **Verify:** The app still connects; the app user cannot list or read other databases.

-->
