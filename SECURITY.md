# Security

## Reporting a vulnerability

Please report security problems privately through GitHub's "Report a vulnerability" button on this repository (Security → Advisories), not in a public issue. You should hear back within a few days.

In scope: anything that makes prodproof leak a secret, run a destructive command its guard should have stopped, or touch a production system.

## What this plugin does on your machine

- Reads your project files, including `.env*` files, to classify keys. Key values are never printed or written to disk by the scripts.
- With `verify-keys.mjs --live` only, sends each key to **its own provider** (Stripe, Supabase, Clerk, OpenAI, Anthropic, Resend) in a read-only request to check it is accepted. Nothing is sent anywhere else.
- Sends probe requests to the local or preview URL you give it. Probes refuse non-local hosts unless you pass `--allow-remote`.
- Installs three hooks that do nothing outside a project containing a `.prodproof/` folder.
- Has no telemetry.

## The fixture is vulnerable on purpose

`fixtures/leaky-saas` contains planted bugs and fake keys. Never deploy it.
