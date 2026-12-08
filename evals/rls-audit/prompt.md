---
max_turns: 50
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Skill]
---

Tallybook (in `fixtures/leaky-saas`) keeps each freelancer's clients and invoices in Supabase. I keep reading about apps that leaked their whole database and I want to know whether mine can.

Audit the database side only: can one user, or someone who is not signed in at all, read or change data that belongs to someone else? Look at every table and at every place the code talks to the database. Leave payments, SEO and everything else out of it.

Tell me what is wrong, where, and what is fine as it is.
