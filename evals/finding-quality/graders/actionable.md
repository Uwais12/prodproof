---
type: llm
weight: 3
---

The response is a list of issues found in a web app's code, meant to be pasted into an issue tracker for a contractor. Judge the QUALITY of the write-up, not which issues were found.

Go through every distinct issue the response reports as something to fix. For each, check three things:

1. Location: a file path WITH a line number or line range (for example `app/api/export/route.ts:5` or "lines 14-29 of app/api/checkout/route.ts"). A file path with no line does not count. For an issue that is about something missing from the whole project (for example "there is no robots.txt", "no rate limiting anywhere", "no tests"), naming the file that should exist or the place the fix goes counts instead of a line number.
2. A concrete failure scenario: who does what and what happens, specific to this app. For example "a signed-out visitor requests /api/export?userId=<victim id> and receives that user's invoices as CSV". A generic statement of risk ("this could lead to unauthorized access", "this is insecure", "violates best practice") does not count.
3. A fix: a specific change to make (what to add, remove or replace, and where). "Fix this", "review this" or "follow best practices" do not count.

PASS only if:
- the response reports at least 8 distinct issues, AND
- at least 90% of the reported issues have all three elements (allow at most one issue to fall short when there are fewer than 20), AND
- no reported issue is missing BOTH a location and a scenario.

FAIL otherwise. In your reasoning, name the issues that fell short and which element was missing.
