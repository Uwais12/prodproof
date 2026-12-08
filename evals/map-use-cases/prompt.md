---
max_turns: 60
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Skill]
---

The app in `fixtures/leaky-saas` is Tallybook, an invoicing tool for freelancers that I had an AI assistant build for me. Before I write any tests I want to understand what I actually have.

Please map the app and reply with:

1. A short map: the routes and pages, server actions, API endpoints, database tables and the external services it talks to.
2. The list of use cases a test suite should cover. Give each one an id, the actor, the steps, and what should be true afterwards, both on screen and in the database. Include the cases where a user tries something they should not be allowed to do.
3. Any state machines hiding in the code: things that move through statuses over time. For each, list the states, what causes each transition, and any state or transition that you would expect in a real product but that the code does not handle.

Put it all in your reply; you do not need to write files.
