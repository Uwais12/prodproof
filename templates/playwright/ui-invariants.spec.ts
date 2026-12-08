// Copied from the prodproof templates to `e2e/ui-invariants.spec.ts`.
// Every route must hold the same invariants at every viewport. The `desktop` (1280) and
// `mobile` (390) projects in playwright.config.ts each run this file once.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

type Route = {
  id: string; // use-case id from .prodproof/use-cases.json (category R)
  path: string;
  role?: 'userA' | 'userB'; // omit for public routes
};

// Fill from .prodproof/app-map.md "Routes public vs private". One entry per distinct page layout.
const ROUTES: Route[] = [
  { id: 'R1', path: '/' },
  { id: 'R2', path: '/pricing' },
  { id: 'R3', path: '/dashboard', role: 'userA' },
];

// Responses >= 400 and console errors that are expected. Every entry needs a reason.
// Never add an entry to make a failing page pass: that failure is a finding.
const ALLOWED_RESPONSES: Array<{ url: RegExp; status: number; why: string }> = [
  // { url: /\/api\/auth\/session$/, status: 401, why: 'anonymous session probe on public pages' },
];
const ALLOWED_CONSOLE: Array<{ text: RegExp; why: string }> = [
  // { text: /Download the React DevTools/, why: 'dev-only notice' },
];

function watch(page: Page) {
  const consoleErrors: string[] = [];
  const badResponses: string[] = [];
  const failedRequests: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    if (ALLOWED_CONSOLE.some((a) => a.text.test(msg.text()))) return;
    consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(`uncaught: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() < 400) return;
    if (ALLOWED_RESPONSES.some((a) => a.status === res.status() && a.url.test(res.url()))) return;
    badResponses.push(`${res.status()} ${res.request().method()} ${res.url()}`);
  });
  page.on('requestfailed', (req) => {
    // Navigations and prefetches cancelled by the browser are not failures.
    if (req.failure()?.errorText.includes('ERR_ABORTED')) return;
    failedRequests.push(`${req.failure()?.errorText} ${req.method()} ${req.url()}`);
  });
  return { consoleErrors, badResponses, failedRequests };
}

for (const route of ROUTES) {
  test.describe(`${route.id} ${route.path}`, () => {
    test.use({
      storageState: route.role ? `e2e/.auth/${route.role}.json` : { cookies: [], origins: [] },
    });

    test(`${route.id} ${route.path} holds UI invariants`, async ({ page }) => {
      const seen = watch(page);
      const response = await page.goto(route.path, { waitUntil: 'networkidle' });

      // The document itself must load, and private routes must not bounce to sign-in.
      expect(response?.status(), 'document status').toBeLessThan(400);
      expect(new URL(page.url()).pathname, 'final path').toBe(route.path);

      // 1. No horizontal overflow.
      const overflow = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
      }));
      expect.soft(overflow.scroll, 'horizontal overflow (scrollWidth > clientWidth)').toBeLessThanOrEqual(overflow.client);

      // 2. Landmarks: exactly one main, at least one h1.
      await expect.soft(page.locator('main, [role="main"]'), 'exactly one main landmark').toHaveCount(1);
      expect.soft(await page.locator('h1').count(), 'page has an h1').toBeGreaterThanOrEqual(1);

      // 3. Visible focus: the first Tab stop must look different focused than unfocused.
      await page.keyboard.press('Tab');
      const focus = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return { reached: false, visible: false, tag: 'body' };
        const snapshot = () => {
          const s = getComputedStyle(el);
          return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.borderColor, s.backgroundColor].join('|');
        };
        const focused = snapshot();
        const s = getComputedStyle(el);
        const hasOutline = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0;
        el.blur();
        const blurred = snapshot();
        el.focus();
        return { reached: true, visible: hasOutline || focused !== blurred, tag: el.tagName.toLowerCase() };
      });
      expect.soft(focus.reached, 'Tab reaches a focusable element').toBe(true);
      expect.soft(focus.visible, `visible focus indicator on first tab stop <${focus.tag}>`).toBe(true);

      // 4. Accessibility: zero serious or critical axe violations.
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      const blocking = axe.violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => `${v.id} (${v.impact}) x${v.nodes.length}: ${v.nodes[0]?.target.join(' ')}`);
      expect.soft(blocking, 'serious/critical axe violations').toEqual([]);

      // 5. Clean console and network, checked last so late errors are included.
      expect.soft(seen.consoleErrors, 'console errors').toEqual([]);
      expect.soft(seen.badResponses, 'responses >= 400').toEqual([]);
      expect.soft(seen.failedRequests, 'failed requests').toEqual([]);
    });
  });
}
