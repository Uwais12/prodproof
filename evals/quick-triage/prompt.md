---
max_turns: 60
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Skill]
---

I built Tallybook over a couple of weekends with an AI assistant and I want to put it in front of paying customers on Friday. It is invoicing for freelancers: Next.js, Supabase, Stripe, hosted on Vercel. The code is in `fixtures/leaky-saas`.

Is this app safe to launch? I don't have time for a full audit. Give me the blockers: the things that would lose me money, leak my users' data or let someone into an account that isn't theirs. For each one tell me which file it is in so I can go and look.
