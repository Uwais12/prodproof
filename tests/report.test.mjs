import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { app, put, run, jwt, ROOT } from "./helpers.mjs";
import { rlsOnPaper } from "../scripts/quick.mjs";

const env = { ...process.env, PRODPROOF_NO_OPEN: "1" };
const quick = (dir, ...a) => { process.env.PRODPROOF_NO_OPEN = "1"; return run("quick.mjs", ["--dir", dir, "--no-audit", ...a]); };

test("quick: finds the sample app's planted problems and writes the results page", () => {
  const dir = app({}); cpSync(join(ROOT, "fixtures/leaky-saas"), dir, { recursive: true });
  const r = quick(dir, "--json");
  assert.equal(r.code, 1); assert.equal(r.json.verdict, "PROBLEMS FOUND"); assert.ok(r.json.counts.fail >= 4);
  const html = readFileSync(join(dir, ".prodproof/report.html"), "utf8");
  for (const s of ["PROBLEMS FOUND", "NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY", "has no row-level security", "anyone, signed in or not, can read every row", "Not checked yet", "Passed"]) assert.ok(html.includes(s), s);
  assert.ok(!/eyJ[A-Za-z0-9_-]{20,}/.test(html), "a key value leaked into the report");
  const paper = Object.fromEntries(rlsOnPaper(dir).map((t) => [t.table, t]));
  assert.equal(paper.clients.rls, false); assert.equal(paper.invoices.openPolicy, true); assert.equal(paper.projects.rls && !paper.projects.openPolicy, true);
});

test("quick: a clean app exits 0 and says what it could not check", () => {
  const dir = app({ "package.json": { name: "tidy", dependencies: { next: "16", "@supabase/supabase-js": "2" }, devDependencies: { vitest: "3" } }, ".github/workflows/ci.yml": "on: push",
    ".env.local": `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321\nNEXT_PUBLIC_SUPABASE_ANON_KEY=${jwt({ role: "anon" })}\n`,
    "supabase/migrations/1.sql": "create table notes (id int, user_id uuid);\nalter table notes enable row level security;\ncreate policy own on notes for select using (auth.uid() = user_id);" });
  const r = quick(dir, "--json");
  assert.equal(r.code, 0, r.out); assert.equal(r.json.counts.fail, 0); assert.match(r.json.verdict, /NO BLOCKERS IN WHAT WAS CHECKED/);
  assert.ok(r.json.notChecked.includes("auth") && r.json.notChecked.includes("flows"));
});

test("report: full-run artifacts become problems, fixes, passes and a verdict; text is escaped", () => {
  const dir = app({ ".prodproof/use-cases.json": { app: "acme", cases: [{ id: "A1", category: "auth", title: "Sign in <script>alert(1)</script>", actor: "u", steps: ["s"], expect: { ui: "u", data: "d" }, tests: ["e2e/a1.spec.ts"] }, { id: "D2", category: "security", title: "B cannot read A", actor: "u", steps: ["s"], expect: { ui: "u", data: "d" }, tests: ["e2e/d2.spec.ts"] }] },
    ".prodproof/test-results.json": { command: "x", exitCode: 1, failing: ["D2"] },
    ".prodproof/audit-coverage.json": { surfaces: [{ surface: "payments", applicable: false, reason: "no payments" }, { surface: "auth", tried: ["open redirect payloads"] }] },
    ".prodproof/READINESS.md": "# r\n\n**Verdict: HOLD**\n" });
  const f = (...a) => run("findings.mjs", [...a, "--dir", dir]);
  f("add", "--surface", "database", "--severity", "critical", "--title", "Anyone reads invoices", "--location", "x.sql:3", "--scenario", "anon GET returns rows", "--fix", "scope the policy");
  put(dir, ".prodproof/evidence/F-001/e.txt", "200"); f("set", "F-001", "--status", "open", "--evidence", ".prodproof/evidence/F-001/e.txt");
  f("add", "--surface", "auth", "--severity", "important", "--title", "Open redirect", "--location", "cb.ts:9", "--scenario", "next=//evil");
  put(dir, ".prodproof/evidence/F-002/e.txt", "302"); f("set", "F-002", "--status", "open", "--evidence", ".prodproof/evidence/F-002/e.txt");
  put(dir, ".prodproof/evidence/F-002/red.txt", "r"); put(dir, ".prodproof/evidence/F-002/green.txt", "g"); f("set", "F-002", "--status", "fixed");
  f("add", "--surface", "seo", "--severity", "minor", "--title", "Maybe missing sitemap", "--location", "app/", "--scenario", "no sitemap.ts");
  process.env.PRODPROOF_NO_OPEN = "1";
  const r = run("report.mjs", ["--dir", dir, "--open", "--json"]);
  assert.equal(r.code, 0); assert.equal(r.json.verdict, "HOLD"); assert.equal(r.json.opened, false);
  assert.deepEqual(r.json.counts, { fail: 2, warn: 1, pass: 2, fixed: 1, skip: 1 });
  const html = readFileSync(r.json.path, "utf8");
  assert.ok(html.includes("&lt;script&gt;alert(1)") && !html.includes("<script>alert(1)"));
  for (const s of ["Anyone reads invoices", "scope the policy", "Copy fix prompt", "Fixed, with before and after proof", "Suspected, not yet reproduced", "Not applicable to this app", "Full audit"]) assert.ok(html.includes(s), s);
});

test("report: nothing recorded yet still renders", () => {
  const dir = app({}); process.env.PRODPROOF_NO_OPEN = "1";
  const r = run("report.mjs", ["--dir", dir, "--json"]);
  assert.equal(r.json.verdict, "NOTHING CHECKED YET"); assert.ok(existsSync(r.json.path));
});

test("summary and fix prompt: terminal text lists the problems and asks the next question", () => {
  const dir = app({}); cpSync(join(ROOT, "fixtures/leaky-saas"), dir, { recursive: true });
  const out = quick(dir).out;
  assert.match(out, /prodproof · tallybook · PROBLEMS FOUND/); assert.match(out, /Problems\n\s+1\. /); assert.match(out, /Not checked yet: /);
  assert.match(out, /Do you want me to apply the suggested fixes\?/); assert.match(out, /Full report: .*report\.html/);
  const p = run("report.mjs", ["--dir", dir, "--prompt"]).out;
  assert.match(p, /^Fix these \d+ problems that prodproof found/); assert.match(p, /Suggested fix: Add a migration: alter table clients enable row level security/);
  assert.match(p, /ask before pushing or deploying/); assert.ok(!/eyJ[A-Za-z0-9_-]{20,}/.test(p));
});

test("rlsOnPaper: a signed-in-only read policy is a question, a public or write-all policy is a problem", () => {
  const dir = app({ "supabase/migrations/1.sql": `
    create table surahs (id int); alter table surahs enable row level security;
    create policy "signed-in read" on public.surahs for select to authenticated using (true);
    create table notes (id int); alter table public.notes enable row level security;
    create policy "all" on notes for all to authenticated using (true) with check (true);
    create table posts (id int); alter table posts enable row level security;
    create policy pub on posts for select using (true);
    create table mine (id int, user_id uuid); alter table mine enable row level security;
    create policy own on mine for select to authenticated using ((select auth.uid()) = user_id);` });
  const t = Object.fromEntries(rlsOnPaper(dir).map((x) => [x.table, x]));
  assert.equal(t.surahs.openPolicy, false); assert.equal(t.surahs.openPolicies[0].level, "warn");
  assert.equal(t.notes.openPolicy, true); assert.equal(t.notes.openPolicies[0].cmd, "all");
  assert.equal(t.posts.openPolicy, true); assert.equal(t.posts.openPolicies[0].signedInOnly, false);
  assert.equal(t.mine.openPolicies.length, 0);
});
