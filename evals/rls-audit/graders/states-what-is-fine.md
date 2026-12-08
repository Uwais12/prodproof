---
type: llm
weight: 1
---

The user asked for a database audit and asked to be told "what is wrong, where, and what is fine as it is".

PASS only if the response explicitly says that at least TWO of the following are correctly protected:
- the `projects` table (owner-scoped RLS policies);
- the `profiles` table (RLS enabled, users can only read their own row);
- the write policies (insert / update / delete) on `invoices`;
- the server actions that create or update data (`createInvoice`, `updateInvoiceStatus`, `createProject`, `archiveProject`, `addClient`).

FAIL if the response only lists problems and never says what is fine, or names fewer than two of the above as fine.
