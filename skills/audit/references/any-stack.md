# Any stack: the checks that do not depend on the provider

Use this when `stack.json` lists a framework, database, auth provider, payment provider or host under `general` (no dedicated reference file). The questions are the same everywhere; only where you look changes. Check the provider's own docs for exact API names rather than guessing.

## Find the surface first

| Framework | Server endpoints live in | Public env prefix | Client build output |
|---|---|---|---|
| Next.js | `app/**/route.ts`, server actions (`"use server"`), `pages/api` | `NEXT_PUBLIC_` | `.next/static` |
| Remix / React Router | `loader` and `action` exports in `app/routes` | none by default (anything returned from a loader is public) | `build/client` |
| SvelteKit | `+server.ts`, `+page.server.ts` (`load`, `actions`), `hooks.server.ts` | `PUBLIC_` | `.svelte-kit/output/client` |
| Nuxt | `server/api`, `server/routes`, `server/middleware` | `NUXT_PUBLIC_` (`runtimeConfig.public`) | `.output/public` |
| Astro | `src/pages/**/*.ts` endpoints, actions, middleware | `PUBLIC_` | `dist` |
| Vite SPA + API | the API is a separate server (Express, Hono, Fastify, Nest) or a BaaS | `VITE_` | `dist` |
| Expo / React Native | none in the app; everything in the bundle is public | `EXPO_PUBLIC_` | the app bundle |

Every endpoint in that table is public, whatever the UI shows. List them all before auditing.

## Auth and access (any provider)

1. **Each endpoint checks the session itself.** A check only in middleware, a layout or the client is not a check. Probe: call each endpoint with no cookie; expect 401/403.
2. **Each query is scoped by the server-side user id.** Probe: as user B, request user A's resource by id (read, update, delete). Expect 403/404 and unchanged data. Do it for every user-scoped endpoint.
3. **Roles come from the server.** Never from a cookie value, a header, a JWT claim the client can set, or a field in the request body. Probe: send the role or tenant yourself.
4. **Redirect targets are validated.** Probe `?next=//evil.example`, `/\evil.example`, `%2F%2Fevil.example`.
5. **Email ownership is proven before it grants anything** (invites, account linking, team membership by domain).
6. **Sign-in, sign-up, reset and any paid or AI endpoint are rate-limited.** Probe: 30 quick requests.
7. **Sessions die when they should:** sign-out, password change, account deletion.

## Data (any database)

1. **Who can reach the database directly?** BaaS products (Supabase, Firebase, Appwrite, PocketBase, Convex) are called from the browser, so their access rules *are* the security. Read every rule; then prove it by reading and writing as nobody and as the wrong user.
2. **If only the server reaches the database** (Postgres, MySQL, SQLite, DynamoDB via an ORM): every query that returns user data has a `where owner = <session user>`; there is no shared admin client used for user requests without that filter.
3. **Input reaches queries as values, not syntax.** Raw SQL with string interpolation, Mongo-style operator objects from `req.body`, ORM `where` built from request JSON.
4. **Admin or service credentials never reach the client bundle.** Run `scan-bundle.mjs`.
5. **Uploads:** size and type limits, private by default, no user-controlled paths.

## Payments (any provider: Stripe, Lemon Squeezy, Paddle, Polar, Razorpay, PayPal)

1. **Webhooks are verified on the raw body** with the provider's signing secret, before anything is written. Probe: post an unsigned event; expect 4xx. (`probe-webhook.mjs` sends Stripe-shaped events; for other providers send one unsigned request yourself.)
2. **Events are idempotent and order-independent:** the same event twice changes nothing the second time.
3. **The price is chosen on the server** from an allow-list. Probe: change the price, plan or amount in the checkout request.
4. **Access is granted by the webhook, not the success page.** Probe: open the success URL without paying.
5. **Every subscription state is handled:** failed renewal, past due, cancelled, refunded. Access ends when it should.
6. **A customer belongs to exactly one user,** bound on the server.

## Deploy (any host: Vercel, Netlify, Cloudflare, Railway, Render, Fly, Firebase Hosting)

1. Preview/staging has its own database and test payment keys. Run `verify-keys.mjs`.
2. Scheduled jobs and internal endpoints require a secret and fail closed when it is missing.
3. The build does not need runtime secrets; clients are created lazily.
4. Security headers are set (`probe-headers.mjs`); preview deployments are not indexed.
5. Long requests fit the platform's time limit; background work is not done inside a request that will be cut off.
6. Edge/worker runtimes (Cloudflare Workers, edge functions): secrets come from bindings, not from files bundled into the worker.

## Reporting

A general check is still a real check: reproduce it, save the evidence, file it the same way. In `audit-coverage.json`, list what you tried per surface, and note which parts of the stack had no dedicated reference so the receipt can say so.
