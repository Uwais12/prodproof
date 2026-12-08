# Market research method

Read this when you run the market half of the grow phase and write `.prodproof/market.md`.

The output is a short, sourced document a founder can act on: who the app is for, who else serves them, what those alternatives charge, what their users complain about, and where this app can credibly stand. It is desk research from public pages. Say so in the document.

## Rules

1. Every factual claim carries a source URL and the date you accessed it. No URL, no claim.
2. Mark each statement as **Fact** (stated on the cited page), **Quote** (verbatim words from the cited page, in quotation marks) or **Inference** (your reasoning; name the facts it rests on).
3. Never fabricate or estimate numbers: no market sizes, user counts, revenue, search volumes or conversion rates unless a cited page states them. If you could not find a number, write "not found".
4. Read the page before citing it. A search-result snippet is not a source. If a page is blocked or paywalled, say "could not open" and do not cite it.
5. Prices change. Record the currency, billing period and access date, and take them from the vendor's own pricing page, not from third-party roundups.
6. A handful of forum posts is anecdote. Report counts honestly ("3 threads, 2 reviews") and never generalise to "users hate X".
7. Send nothing about the user or the app's private details to outside services. Search queries describe the category, not the user's name, repo or unreleased features.
8. If no web search or fetch tool is available in the session, stop and say so; write what can be derived from the app alone and list the research as not done. Do not fill gaps from memory.

## Method

### 1. Audience and job, from the app map

Read `.prodproof/app-map.md` (Purpose, Audiences & roles, Features, Plans & limits). Write, in one or two sentences each:

- Who the primary user is (role, context, size of team).
- The job they hire the app for, and what they used before (spreadsheet, a general tool, nothing).
- The three features the code actually delivers best. Only features that exist in the map; no roadmap.
- Current pricing from the code (plans, prices, limits).

This section is sourced from the repo; cite file paths, not URLs.

### 2. Find the alternatives

Search for the job, not the product: "<job> software", "<job> tool for <audience>", "alternative to <known tool>", "best <category> <year>", "how do I <job>" on forums. Collect candidates in three groups:

- **Direct**: same job, same audience.
- **Adjacent**: a larger or general tool people bend to this job.
- **Do nothing / manual**: spreadsheet, email, pen and paper. Always include it; it is usually the real competitor.

Keep 4–7 that a buyer would realistically shortlist. Record how you found each (query used).

### 3. Read their pricing and feature pages

For each alternative open the vendor's own site and record:

- Positioning line: the headline on their home page, quoted.
- Who they say it is for.
- Plans: name, price, billing period, the limit that forces an upgrade, free tier or trial.
- Features relevant to the job: present / absent / paid add-on, each with the page it came from.
- Anything they do not do that they say so explicitly (docs, FAQ, roadmap).

"Absent" means "not found on their pricing, features or docs pages on <date>", and is written that way.

### 4. Collect complaints

Look where users speak freely: community forums, discussion sites, public review sites, app-store reviews, public issue trackers, comment threads on launch posts. Queries: "<product> alternative", "<product> too expensive", "<product> problems", "switched from <product>", "<job> frustrating".

For each complaint record: a short verbatim quote, URL, date of the post, and a theme. Group into themes (price, complexity, missing feature, reliability, support, lock-in, onboarding). Prefer posts from the last two years; note the age of older ones. Also record what people praise: do not position against a competitor's best-loved strength.

### 5. Build the gap matrix

Rows are the needs that came up in complaints and in the audience's job, in the buyer's words. Columns are this app and each alternative. Cells are `yes` / `partial` / `no` / `unknown` with a footnote number to the source. For this app, the source is a file path or a use-case id from `.prodproof/use-cases.json`; if a capability is not covered by a passing test, write `partial`.

A gap worth acting on is a row where: the need appears in several independent complaints, most alternatives are `no` or `partial`, and this app is `yes` or could be with small effort. List at most three, each with its supporting sources. Also list the rows where this app is behind: table stakes it lacks.

### 6. Positioning line

One sentence, built only from facts in the matrix:

> For <audience> who <job / pain>, <app> is the <category> that <one difference that is true today>, unlike <the usual alternative> which <sourced limitation>.

Give the line plus two alternates aimed at different audiences or gaps. Under each, list the facts it depends on. No superlatives, nothing unverifiable ("fastest", "best", "most secure"), no claims about features that are not in the app map.

### 7. Keyword ideas

From the buyer's vocabulary in the complaints and from the competitors' page titles, list 10–20 phrases grouped by intent:

- problem ("how to …"), solution ("… software"), comparison ("… alternative", "… vs …"), and long-tail by audience ("… for freelancers").

Map each to an existing public route or mark "needs a page". Do not state search volume or difficulty unless the user has connected a keyword-data tool; then cite the tool and date. Otherwise label the list "ideas, unvalidated".

### 8. Pricing sanity check

Compare this app's plans (from step 1) with the alternatives' (step 3) on the same unit (per user, per month, same currency; note conversions and the rate source if you convert). State:

- Where the app sits: below, within or above the observed range, with the range and its sources.
- Whether the value metric (what the price scales with) matches what the alternatives charge for.
- Whether the free tier's limit lets a user reach the product's main outcome before paying.
- Mismatches between the pricing page and the enforced limits in code (from the app map's Plans & limits). A limit advertised but not enforced, or enforced but not advertised, is a finding for the fix phase, not a marketing note.

Offer observations and options, labelled Inference. Do not prescribe a price.

## market.md layout

Write `.prodproof/market.md`:

```markdown
# Market research — {{app}} ({{date}})

Desk research from public pages, accessed {{date}}. Facts are cited; inferences are labelled.
Not validated with customers.

## Audience and job
- Primary user: … (source: .prodproof/app-map.md)
- Job: …
- Today's alternative: …

## Alternatives
| Name | Type | Their positioning (quote) | Entry price | Free tier | Source |
|---|---|---|---|---|---|
| … | direct | "…" | $12/user/mo, annual | 14-day trial | [1] |
| Spreadsheet | manual | n/a | free | n/a | — |

## What their users complain about
| Theme | Count | Example (quote) | Source |
|---|---|---|---|
| Price jumps at team size | 4 posts | "…" | [5] (2026-03) |

## What their users praise
- … [7]

## Gap matrix
| Need | {{app}} | Alt A | Alt B | Alt C | Manual |
|---|---|---|---|---|---|
| Recurring invoices | yes (C4) | yes [2] | paid add-on [3] | no [4] | no |
| Works on a phone | partial (R1 failing) | yes [2] | unknown | yes [4] | partial |

Gaps worth acting on:
1. … — evidence: [5], [6], [9]

Where {{app}} is behind:
1. … — evidence: [2], [3]

## Positioning
> For …, {{app}} is the … that …, unlike … which … [3]

Depends on: …
Alternates: …

## Keyword ideas (unvalidated)
| Phrase | Intent | Page |
|---|---|---|
| … alternative | comparison | needs a page |

## Pricing sanity check
- Observed range for the entry paid plan: … to … per … [1][2][3]
- {{app}}: … (source: app-map, Plans & limits)
- Inference: …

## Not found / not done
- …

## Sources
[1] https://… — pricing page, accessed {{date}}
[2] https://… — features page, accessed {{date}}
```

Before finishing: every `[n]` in the body resolves to a URL in Sources; every URL in Sources was opened in this session; every number in the document appears on its cited page; the file contains no claim about this app that the app map or a test does not support. The phase contract requires at least one `http` link in this file.
