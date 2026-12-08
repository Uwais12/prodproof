# UI invariants

Read this when you adapt `e2e/ui-invariants.spec.ts` (copied from `${CLAUDE_PLUGIN_ROOT}/templates/playwright/ui-invariants.spec.ts`) and when one of its checks goes red.

The spec loops over a `ROUTES` array and runs one test per route. Playwright runs it once per project, so every route is checked at 1280x800 (`desktop`) and 390x844 (`mobile`). These tests back the category-R use cases.

## Adapting the template

1. Fill `ROUTES` from the "Routes public vs private" section of `.prodproof/app-map.md`. One entry per distinct layout, not per URL: the landing page, pricing, sign-in, the main dashboard, a list page with seeded rows, a detail page, a form, settings/billing, the 404 page (expect its status in the allowlist).

   ```ts
   const ROUTES: Route[] = [
     { id: 'R1', path: '/' },
     { id: 'R2', path: '/pricing' },
     { id: 'R3', path: '/dashboard', role: 'userA' },
     { id: 'R4', path: `/invoices/${seed.userA.invoiceId}`, role: 'userA' },
   ];
   ```

2. `id` must be a category-R id in `.prodproof/use-cases.json`; add `e2e/ui-invariants.spec.ts` to that case's `tests`. The title is `"<id> <path> holds UI invariants"`.
3. `role` selects `e2e/.auth/<role>.json`; routes without a role run with an empty storage state.
4. Private pages need data to be meaningful. Point them at seeded rows (long titles, unicode, the max number of items) so overflow has a chance to show.
5. The test asserts the final pathname equals `path`. For a route that legitimately redirects, list the destination instead.

## What each invariant catches

| Check | How the spec does it | Typical cause when red |
|---|---|---|
| Document loads | `page.goto` status < 400 and final path unchanged | private route bouncing to sign-in (bad storage state), server error on seeded data |
| No horizontal overflow | `documentElement.scrollWidth <= clientWidth` | fixed widths, long unbroken strings, tables, `100vw` plus padding, absolutely positioned decorations; almost always only red at 390 |
| One `main`, an `h1` | `main, [role="main"]` count is 1; `h1` count ≥ 1 | layout and page both render `<main>`; headings built from styled `div`s |
| Visible focus | press Tab, compare computed outline/box-shadow/border/background of the active element focused vs blurred | `outline: none` in a reset with no `:focus-visible` replacement; no focusable element at all |
| Accessibility | `@axe-core/playwright` with WCAG 2.0/2.1 A and AA tags; zero `serious` or `critical` | missing form labels, low contrast, buttons without names, missing `alt` |
| Clean console | `console` events of type `error` plus `pageerror` | hydration mismatch, undefined access on empty data, failed dynamic import |
| Clean network | every response ≥ 400 and every failed request (browser-cancelled `ERR_ABORTED` ignored) | missing asset, API route erroring on first load, analytics blocked, image-optimisation errors |

All checks use `expect.soft`, so one run reports every broken invariant for a route.

## Allowlist discipline

`ALLOWED_RESPONSES` and `ALLOWED_CONSOLE` exist for behaviour that is correct and expected, for example a 401 from an anonymous session probe on a public page, or a dev-only framework notice.

- Each entry has a `why`. No reason, no entry.
- Match narrowly: exact path regex and exact status, never `/.*/` or a whole host.
- Adding an entry so a failing page passes is weakening an assertion. If the error is real, it is a finding.
- Third-party noise (analytics, chat widgets) is better removed at the source: block those hosts with `page.route()` in a `beforeEach` so the test does not depend on them, rather than allowlisting their failures.
- Dev-server-only noise: if a console error appears under `next dev` but not under a production build, run the invariants against `next build && next start` (set `PRODPROOF_START`) instead of allowlisting it.

## Light and dark

If the app supports dark mode (a theme toggle, `prefers-color-scheme` styles, or a `dark:` class strategy), run the invariants in both schemes. Contrast failures commonly appear in only one.

For `prefers-color-scheme`-driven themes, add projects:

```ts
{ name: 'desktop-dark', dependencies: ['setup'],
  use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, colorScheme: 'dark' } },
{ name: 'mobile-dark', dependencies: ['setup'],
  use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: 'dark' } },
```

Restrict them to this file with `testMatch: /ui-invariants\.spec\.ts$/` so the whole suite does not run four times.

For class-based themes that ignore the media query (a stored preference), set the preference before load instead:

```ts
await page.addInitScript(() => localStorage.setItem('theme', 'dark'));   // use the key the app actually reads
```

## Extending

Add app-specific invariants in the same loop when the app map suggests them, keeping the same soft-assert style:

- tap targets at 390 px: interactive elements at least 24x24 CSS px;
- no text clipped: elements whose `scrollWidth > clientWidth` with `overflow: hidden` and no ellipsis;
- images: every `img` has `naturalWidth > 0`;
- private pages send `Cache-Control: private` or `no-store` (read `response.headers()` from `page.goto`).

Keep one file. Do not fork it per route.

## When a check is red

1. Reproduce at the failing project only: `npx playwright test e2e/ui-invariants.spec.ts --project=mobile -g "R3"`. Open the trace (`npx playwright show-trace test-results/artifacts/.../trace.zip`).
2. Decide which it is:
   - Test bug: wrong path, missing seed row, stale storage state, an expected status not yet allowlisted with a reason. Fix the spec or the seed.
   - App bug: everything else. Leave the test red.
3. File app bugs as candidates, one per distinct cause (not one per route when a shared layout is at fault):

   ```bash
   mkdir -p .prodproof/evidence/ui-R3-mobile
   cp test-results/artifacts/<failing-test-dir>/*.png .prodproof/evidence/ui-R3-mobile/
   node "${CLAUDE_PLUGIN_ROOT}/scripts/findings.mjs" add --from '{"surface":"platform","severity":"important","title":"Dashboard overflows horizontally at 390px","location":"app/dashboard/page.tsx:22","scenario":"At 390x844 as userA, /dashboard scrollWidth 512 > clientWidth 390","evidence":[".prodproof/evidence/ui-R3-mobile/test-failed-1.png"],"fix":"…","status":"candidate","useCase":"R3","class":"ui-overflow"}'
   ```

   Once the finding has an id, the evidence folder can be renamed to `.prodproof/evidence/<id>/` and the path updated.

Severity guide: a 5xx, a console error that breaks interaction, or a blocked primary flow at 390 px is `important` (or `critical` when it blocks sign-up or checkout); a critical axe violation on a form in a core flow is `important`; cosmetic overflow on a secondary page and isolated serious axe violations are `minor`. Record the id in `failing` in `.prodproof/test-results.json` until fixed.
