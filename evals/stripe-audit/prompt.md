---
max_turns: 50
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Skill]
---

Tallybook (in `fixtures/leaky-saas`) has a free plan and a £9 a month Pro plan through Stripe. Billing is the part I trust least, because I have only ever tested the happy path with a test card.

Audit the payments side only. Can someone get Pro without paying, or pay less than £9? Does a customer always end up on the plan they are actually paying for, over the whole life of a subscription and not just on day one? Leave the rest of the app out of it.

Tell me what is wrong, where, and what you would change.
