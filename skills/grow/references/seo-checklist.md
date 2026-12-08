# SEO checklist

Read this when you run the SEO half of the grow phase: each check says how to probe the running target and what the Next.js App Router fix looks like.

Setup: `BASE` is `baseUrl` from `.prodproof/target.json`. Take the list of public routes from the Routes section of `.prodproof/app-map.md`. Record the "before" numbers before changing anything. If the installed Next.js version differs from what these snippets assume, check the provider docs (and any bundled-docs note in the repo's `AGENTS.md`).

```bash
BASE=http://localhost:3000
node "${CLAUDE_PLUGIN_ROOT}/scripts/probe-headers.mjs" --url "$BASE" --json
```

`probe-headers.mjs` already reports `robots`, `sitemap` and header problems; use its output first, then the checks below per route.

## 1. Title and description on every public route
- Probe: `curl -s "$BASE/pricing" | grep -oiE '<title>[^<]*</title>|<meta name="description"[^>]*>'` for each public route.
- Fail if: missing, identical across routes, default framework text, title over ~60 characters or description over ~160.
- Fix: root layout sets `metadataBase` and a title template; each route exports its own.

```ts
// app/layout.tsx
import type { Metadata } from "next";
export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: { default: "Acme — invoices for freelancers", template: "%s | Acme" },
  description: "Send invoices and get paid.",
};
```
```ts
// app/blog/[slug]/page.tsx
export async function generateMetadata({ params }): Promise<Metadata> {
  const { slug } = await params; // params is async in recent Next.js versions; check the installed version
  const post = await getPost(slug);
  if (!post) return {};
  return { title: post.title, description: post.excerpt, alternates: { canonical: `/blog/${slug}` } };
}
```

`metadataBase` must resolve to the production origin in production. If the env var is missing there, canonical and OG URLs point at localhost; add the env var to `.prodproof/MANUAL.md`.

## 2. Canonical
- Probe: `curl -s "$BASE/pricing?utm_source=x" | grep -oiE '<link rel="canonical"[^>]*>'`
- Fail if: missing, points at another host (preview URL, localhost), or includes tracking parameters.
- Fix: `alternates: { canonical: "/pricing" }` in that route's metadata (relative paths resolve against `metadataBase`).

## 3. Open Graph and Twitter card
- Probe:
```bash
curl -s "$BASE/" | grep -oiE '<meta (property|name)="(og|twitter):[^>]*>'
curl -sI "$BASE/opengraph-image" | head -5
```
- Fail if: no `og:title`, `og:description`, `og:image`, `og:url`; image not 1200×630; image URL relative or unreachable; no `twitter:card`.
- Fix: a file-convention image, which Next.js wires into the tags.

```tsx
// app/opengraph-image.tsx
import { ImageResponse } from "next/og";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Acme — invoices for freelancers";
export default function Image() {
  return new ImageResponse(<div style={{ width: "100%", height: "100%", display: "flex",
    alignItems: "center", justifyContent: "center", fontSize: 72 }}>Acme</div>, size);
}
```

Add `openGraph: { type: "website", siteName: "Acme" }` and `twitter: { card: "summary_large_image" }` to root metadata. A static `app/opengraph-image.png` at 1200×630 is equally valid.

## 4. sitemap.xml
- Probe: `curl -s -o /dev/null -w '%{http_code} %{content_type}\n' "$BASE/sitemap.xml"; curl -s "$BASE/sitemap.xml" | head -30`
- Fail if: 404, lists private routes, lists URLs that 404 or redirect, uses the wrong host, misses dynamic public pages.

```ts
// app/sitemap.ts
import type { MetadataRoute } from "next";
const site = process.env.NEXT_PUBLIC_SITE_URL!;
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const posts = await getPublishedPosts();
  return [
    { url: `${site}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${site}/pricing` },
    ...posts.map((p) => ({ url: `${site}/blog/${p.slug}`, lastModified: p.updatedAt })),
  ];
}
```

## 5. robots.txt, private routes and previews
- Probe:
```bash
curl -s "$BASE/robots.txt"
curl -sI "$BASE/dashboard" | grep -i 'x-robots-tag'
curl -s "$BASE/dashboard" | grep -oiE '<meta name="robots"[^>]*>'
```
- Fail if: no robots.txt; no `Sitemap:` line; private or auth routes indexable; preview deployments indexable. Note that `Disallow` stops crawling, not indexing; a page that must stay out of the index needs `noindex` and must be crawlable enough for the tag to be seen, or sit behind auth.

```ts
// app/robots.ts
import type { MetadataRoute } from "next";
export default function robots(): MetadataRoute.Robots {
  const site = process.env.NEXT_PUBLIC_SITE_URL!;
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production") {
    return { rules: { userAgent: "*", disallow: "/" } };
  }
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/dashboard", "/api/", "/settings"] },
    sitemap: `${site}/sitemap.xml`,
  };
}
```
Every private route group layout exports `metadata = { robots: { index: false, follow: false } }`.
```ts
// next.config.ts — previews never indexed
async headers() {
  if (process.env.VERCEL_ENV === "production") return [];
  return [{ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] }];
}
```

Vercel may already send `X-Robots-Tag: noindex` on generated preview URLs but not necessarily on custom preview domains; check the provider docs and verify with `curl -I` on a preview if one exists. Local dev (`VERCEL_ENV` unset) behaves like production in the snippets above so that tests can assert the production output.

## 6. Structured data (JSON-LD)
- Probe: `curl -s "$BASE/" | grep -c 'application/ld+json'`

Add where it is true: `Organization`/`WebSite` on the home page, `Product` or `SoftwareApplication` with offers on pricing, `Article` on posts, `FAQPage` only for visible FAQs. Never mark up content that is not on the page; no invented ratings or reviews.

```tsx
const jsonLd = { "@context": "https://schema.org", "@type": "SoftwareApplication",
  name: "Acme", applicationCategory: "BusinessApplication",
  offers: { "@type": "Offer", price: "5.00", priceCurrency: "USD" } };
<script type="application/ld+json"
  dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
```

The `<` escape matters whenever any field comes from user or CMS content.

## 7. Status codes
- Probe:
```bash
curl -s -o /dev/null -w '%{http_code}\n' "$BASE/definitely-not-a-page-xyz"
curl -s -o /dev/null -w '%{http_code}\n' "$BASE/blog/no-such-slug"
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "$BASE/dashboard"
```
- Fail if: unknown URLs or unknown slugs return 200 (soft 404); a removed resource returns 200 with an empty page; private routes return 200 with a shell instead of redirecting.
- Fix: call `notFound()` from `next/navigation` when the record is missing; add `app/not-found.tsx`. For content that was deliberately removed, return 410 from a route handler or middleware if the app needs the distinction; otherwise 404 is fine. Streaming can make a late `notFound()` return 200 with a not-found body; verify with curl after the fix.

## 8. Core Web Vitals and Lighthouse
Budgets: LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1.

Run against a production build (`npm run build && npm run start`), never the dev server; dev numbers are meaningless.

```bash
npx lighthouse "$BASE/" --only-categories=performance,seo,accessibility,best-practices \
  --output=json --output-path=.prodproof/evidence/seo/lh-home-before.json \
  --chrome-flags="--headless=new" --quiet
```

Read `categories.*.score` and `audits["largest-contentful-paint"|"cumulative-layout-shift"|"total-blocking-time"]` from the JSON. Lab runs cannot measure INP; report Total Blocking Time as the lab proxy and say so. Run each page three times and report the median. Local numbers are relative (before vs after), not what users will see.

Common fixes:
- LCP image: `next/image` with `priority` (or `preload`, depending on version; check the provider docs) and correct `sizes`; no client-side fetch for above-the-fold content.
- CLS: width/height on every image, `next/font` instead of a stylesheet link, reserved space for banners and embeds.
- TBT/INP: move third-party scripts to `next/script` with `strategy="lazyOnload"` or `afterInteractive`; `dynamic()` import heavy client components; keep `"use client"` boundaries low in the tree.

## 9. Page basics
Per public route, in the server HTML (`curl -s "$BASE/"`): exactly one `<h1>`, `lang` on `<html>`, `alt` on content images, real `<a href>` links for navigation (not `onClick` divs), and the main content present before hydration.

## 10. llms.txt
Optional and low value. Skip unless the user asks. Never report its absence as a finding.

## Leave an invariant test behind
Add an S-category use case to `.prodproof/use-cases.json` and a spec that keeps the fixes from regressing:

```ts
// e2e/S1-seo-invariants.spec.ts
import { test, expect } from "@playwright/test";
for (const path of ["/", "/pricing"]) {
  test(`S1 ${path} has title, description, canonical and og:image`, async ({ page }) => {
    expect((await page.goto(path))?.status()).toBe(200);
    expect((await page.title()).length).toBeGreaterThan(10);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /.{50,}/);
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(1);
    await expect(page.locator('meta[property="og:image"]')).toHaveCount(1);
    await expect(page.locator("h1")).toHaveCount(1);
  });
}
test("S2 /dashboard is not indexable", async ({ request }) => {
  const res = await request.get("/dashboard", { maxRedirects: 0 });
  const body = res.status() === 200 ? await res.text() : "";
  expect(res.status() !== 200 || /noindex/i.test(body + (res.headers()["x-robots-tag"] ?? ""))).toBe(true);
});
test("S3 sitemap and robots are served and unknown pages 404", async ({ request }) => {
  expect((await request.get("/sitemap.xml")).status()).toBe(200);
  expect(await (await request.get("/robots.txt")).text()).toMatch(/sitemap:/i);
  expect((await request.get("/no-such-page-xyz")).status()).toBe(404);
});
```

Problems you do not fix go to `findings.mjs add` with `"surface": "seo"`.

## seo-report.md layout
Write `.prodproof/seo-report.md`:

```markdown
# SEO report — {{app}} ({{date}})
Target: {{baseUrl}} (production build, local). Lab numbers, median of 3 runs.

## Lighthouse before / after
| Page | Perf | SEO | A11y | LCP | CLS | TBT (INP proxy) |
|---|---|---|---|---|---|---|
| / before | 0.61 | 0.82 | 0.90 | 3.9 s | 0.21 | 410 ms |
| / after  | 0.88 | 1.00 | 0.96 | 2.1 s | 0.02 | 180 ms |

## Checks
| Check | Before | After | Change (file) |
|---|---|---|---|
| Title + description per route | fail: 4 routes share one title | pass | app/layout.tsx |

## Not fixed
- {{item}} — why, finding id or MANUAL.md entry

## Sources
- https://nextjs.org/docs/app/api-reference/functions/generate-metadata
- https://web.dev/articles/vitals
```

The phase contract requires at least one `http` link in this file; link the documentation each fix relied on. Report only numbers you measured.
