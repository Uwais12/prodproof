import { test } from "node:test";
import assert from "node:assert/strict";
import { app, run, jwt, ROOT } from "./helpers.mjs";
import { join } from "node:path";
import { existsSync } from "node:fs";

test("detect-stack: Next + Supabase + Stripe on Vercel", () => {
  const dir = app({ "package.json": { name: "acme", dependencies: { next: "^16.0.1", react: "19.2.0", "@supabase/supabase-js": "^2", "@supabase/ssr": "^0.5", stripe: "^17", zod: "^3" }, devDependencies: { typescript: "^5", "@playwright/test": "^1.56", eslint: "^9" }, scripts: { dev: "next dev", test: "node --test" } },
    "app/page.tsx": "", "vercel.json": { crons: [{ path: "/api/cron/daily", schedule: "0 5 * * *" }] }, "supabase/migrations/1.sql": "", "middleware.ts": "", "pnpm-lock.yaml": "", "AGENTS.md": "read node_modules/next/dist/docs first" });
  const s = run("detect-stack.mjs", ["--dir", dir, "--json", "--write"]).json;
  assert.equal(s.framework, "next"); assert.equal(s.frameworkVersion, "16.0.1"); assert.equal(s.router, "app");
  assert.deepEqual(s.db, ["supabase"]); assert.deepEqual(s.auth, ["supabase-auth"]); assert.deepEqual(s.payments, ["stripe"]);
  assert.equal(s.host, "vercel"); assert.equal(s.packageManager, "pnpm"); assert.deepEqual(s.tests, ["playwright", "node:test"]);
  assert.deepEqual(s.crons, ["/api/cron/daily"]); assert.equal(s.supported, true); assert.equal(s.middleware, "middleware.ts");
  assert.ok(s.notes.some((n) => /bundled Next\.js docs/.test(n))); assert.ok(existsSync(join(dir, ".prodproof/stack.json")));
});

test("detect-stack: Mongo + NextAuth + Clerk variants, and an empty folder", () => {
  const s = run("detect-stack.mjs", ["--dir", app({ "package.json": { dependencies: { next: "15.1.0", mongoose: "8", "next-auth": "5" } }, "pages/index.js": "" }), "--json"]).json;
  assert.deepEqual([s.db, s.auth, s.router], [["mongodb"], ["nextauth"], "pages"]);
  const c = run("detect-stack.mjs", ["--dir", app({ "package.json": { dependencies: { next: "15", "@clerk/nextjs": "6", "@supabase/supabase-js": "2" } } }), "--json"]).json;
  assert.deepEqual(c.auth, ["clerk"]);
  assert.equal(run("detect-stack.mjs", ["--dir", app({})]).code, 1);
});

test("scan-bundle: finds secrets in the bundle and secret-named public vars, never prints values", () => {
  const key = "sk_test_" + "Q".repeat(30), svc = jwt({ role: "service_role" });
  const dir = app({ ".next/static/chunks/main.js": `const a="${key}";const b="${svc}";const ok="${jwt({ role: "anon" })}"`, "public/config.json": '{"db":"postgres://admin:hunter2@db.example.com/app"}',
    "app/admin/page.tsx": "const k = process.env.NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY", "lib/ok.ts": "const u = process.env.NEXT_PUBLIC_SUPABASE_URL" });
  const r = run("scan-bundle.mjs", ["--dir", dir, "--json"]);
  assert.equal(r.code, 1);
  const kinds = r.json.findings.map((f) => f.kind).sort();
  assert.equal(kinds.length, 4, JSON.stringify(kinds));
  assert.ok(kinds.some((k) => /Stripe test secret/.test(k))); assert.ok(kinds.some((k) => /service-role/.test(k))); assert.ok(kinds.some((k) => /Database URL/.test(k))); assert.ok(kinds.some((k) => /NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY/.test(k)));
  const text = run("scan-bundle.mjs", ["--dir", dir]).out;
  assert.ok(!text.includes(key) && !text.includes("hunter2") && !text.includes(svc));
  assert.equal(run("scan-bundle.mjs", ["--dir", app({ "app/page.tsx": "export default function P(){}" })]).code, 0);
});

test("every script answers --help", () => {
  for (const s of ["detect-stack", "verify-keys", "contract", "findings", "probe-rls", "probe-webhook", "probe-headers", "scan-bundle", "quick", "report"]) {
    const r = run(`${s}.mjs`, ["--help"]); assert.equal(r.code, 0, s); assert.match(r.out, /Usage:/);
  }
});

test("plugin manifest and hooks file are valid JSON pointing at files that exist", async () => {
  const { readFileSync } = await import("node:fs");
  const m = JSON.parse(readFileSync(join(ROOT, ".claude-plugin/plugin.json"), "utf8"));
  assert.ok(m.name && m.version && m.description);
  const h = JSON.parse(readFileSync(join(ROOT, "hooks/hooks.json"), "utf8"));
  for (const ev of Object.values(h.hooks)) for (const g of ev) for (const x of g.hooks) {
    const p = /scripts\/hooks\/[a-z-]+\.mjs/.exec(x.command)[0]; assert.ok(existsSync(join(ROOT, p)), p);
  }
});

test("detect-stack: other stacks get the full method, split into deep and general checks", () => {
  const sk = run("detect-stack.mjs", ["--dir", app({ "package.json": { dependencies: { "@sveltejs/kit": "2.5.0", firebase: "11", "@lemonsqueezy/lemonsqueezy.js": "4" } }, "netlify.toml": "" }), "--json"]).json;
  assert.equal(sk.framework, "sveltekit"); assert.equal(sk.supported, true);
  assert.deepEqual(sk.deep, []); assert.deepEqual(sk.general, ["sveltekit", "firebase", "firebase-auth", "lemonsqueezy", "netlify"]);
  assert.ok(sk.notes.some((n) => /general method/.test(n)));
  const mix = run("detect-stack.mjs", ["--dir", app({ "package.json": { dependencies: { next: "16", "@supabase/supabase-js": "2", "@auth0/nextjs-auth0": "4", stripe: "19" } }, "wrangler.toml": "" }), "--json"]).json;
  assert.deepEqual(mix.deep, ["next", "supabase", "stripe"]); assert.deepEqual(mix.general, ["auth0", "cloudflare"]);
  const api = run("detect-stack.mjs", ["--dir", app({ "package.json": { dependencies: { hono: "4", pg: "8" } } }), "--json"]).json;
  assert.equal(api.framework, "node-server"); assert.equal(api.supported, true);
  assert.equal(run("detect-stack.mjs", ["--dir", app({ "package.json": { dependencies: { lodash: "4" } } }), "--json"]).json.supported, false);
});

test("scan-bundle finds the client build of other frameworks and their public prefixes", () => {
  const key = "sk_test_" + "Z".repeat(30);
  const vite = app({ "dist/assets/index.js": `const k="${key}"`, "src/lib/api.ts": "const s = import.meta.env.VITE_STRIPE_SECRET_KEY" });
  const r = run("scan-bundle.mjs", ["--dir", vite, "--json"]).json;
  assert.equal(r.built, true); assert.equal(r.findings.length, 2);
  const nuxt = app({ ".output/public/_nuxt/entry.js": `x="${key}"` });
  assert.equal(run("scan-bundle.mjs", ["--dir", nuxt, "--json"]).json.findings.length, 1);
});
