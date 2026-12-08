import { test } from "node:test";
import assert from "node:assert/strict";
import { app, put, gitInit, run } from "./helpers.mjs";

const UC = { app: "t", cases: [
  { id: "A1", category: "auth", title: "Sign in", actor: "visitor", steps: ["open /login"], expect: { ui: "dashboard", data: "session row" }, tests: ["e2e/A1.spec.ts"] },
  { id: "C1", category: "core", title: "Create", actor: "user", steps: ["click new"], expect: { ui: "row", data: "1 row" }, tests: ["e2e/C1.spec.ts"] },
  { id: "C2", category: "core", title: "Edit", actor: "user", steps: ["edit"], expect: { ui: "saved", data: "updated" }, tests: ["e2e/C1.spec.ts"] },
  { id: "D1", category: "security", title: "B cannot read A", actor: "user B", steps: ["GET A"], expect: { ui: "404", data: "no rows" }, tests: ["e2e/D1.spec.ts"] },
  { id: "P1", category: "payments", title: "Upgrade", actor: "user", steps: ["checkout"], expect: { ui: "pro", data: "plan=pro" }, tests: ["e2e/P1.spec.ts"] },
] };
const SM = { machines: [{ name: "subscription", entity: "profiles.plan", states: ["none", "active"], transitions: [{ from: "none", to: "active", on: "checkout.session.completed" }], illegal: [] }] };
const check = (dir, phase) => run("contract.mjs", ["check", phase, "--dir", dir, "--json"]);

test("setup: needs stack, target, clean keys, and a non-default branch", () => {
  const dir = app({ "package.json": { name: "t" } }); const g = gitInit(dir);
  let r = check(dir, "setup"); assert.equal(r.code, 1); assert.equal(r.json.missing.length, 4);
  run("detect-stack.mjs", ["--dir", dir, "--write"]); run("verify-keys.mjs", ["--dir", dir, "--write"]);
  put(dir, ".prodproof/target.json", { baseUrl: "http://localhost:3000", start: "npm run dev" });
  r = check(dir, "setup"); assert.deepEqual(r.json.missing.map((m) => /default branch/.test(m)), [true]);
  g("switch", "-q", "-c", "prodproof/review");
  assert.equal(check(dir, "setup").code, 0);
});

test("map: validates use cases and state machines", () => {
  const dir = app({});
  assert.equal(check(dir, "map").json.missing.length, 3);
  put(dir, ".prodproof/app-map.md", "# App map\n\nA real description of the app.\n");
  put(dir, ".prodproof/use-cases.json", { app: "t", cases: [{ id: "x1", category: "auth" }] });
  put(dir, ".prodproof/state-machines.json", { machines: [{ name: "s", entity: "e", states: ["a", "b"], transitions: [{ from: "a", to: "zzz", on: "x" }] }] });
  const m = check(dir, "map").json.missing.join("\n");
  assert.match(m, /id must be a capital letter/); assert.match(m, /expect\.ui and expect\.data/); assert.match(m, /no "security" case/); assert.match(m, /from\/to must be declared states/);
  put(dir, ".prodproof/use-cases.json", UC); put(dir, ".prodproof/state-machines.json", SM);
  assert.equal(check(dir, "map").code, 0);
});

test("test: every use case needs a test that names it; red tests need a finding", () => {
  const dir = app({ ".prodproof/use-cases.json": UC, "e2e/A1.spec.ts": 'test("A1 sign in")', "e2e/C1.spec.ts": 'test("C1 create")', "e2e/D1.spec.ts": 'test("D1 isolation")' });
  let m = check(dir, "test").json.missing.join("\n");
  assert.match(m, /C2: e2e\/C1\.spec\.ts does not mention "C2"/); assert.match(m, /P1: test file e2e\/P1\.spec\.ts does not exist/); assert.match(m, /test-results\.json is missing/);
  put(dir, "e2e/C1.spec.ts", 'test("C1 create"); test("C2 edit")'); put(dir, "e2e/P1.spec.ts", 'test("P1 upgrade")');
  put(dir, ".prodproof/test-results.json", { command: "npx playwright test", exitCode: 1, failing: ["D1"] });
  m = check(dir, "test").json.missing; assert.equal(m.length, 1); assert.match(m[0], /D1 is failing with no finding/);
  const add = run("findings.mjs", ["add", "--dir", dir, "--surface", "database", "--severity", "critical", "--title", "B reads A", "--location", "x.sql:1", "--scenario", "B gets A's rows", "--use-case", "D1"]);
  assert.equal(add.code, 0, add.err);
  assert.equal(check(dir, "test").code, 0);
});

test("findings: evidence rules and legal transitions", () => {
  const dir = app({});
  const f = (...a) => run("findings.mjs", [...a, "--dir", dir]);
  assert.equal(f("add", "--surface", "nope", "--severity", "critical", "--title", "t").code, 1);
  f("add", "--surface", "payments", "--severity", "critical", "--title", "Webhook unsigned", "--location", "app/api/stripe/route.ts:8", "--scenario", "POST a fake event, user becomes pro");
  assert.match(f("set", "F-001", "--status", "fixed").err, /can only become open or withdrawn/);
  assert.match(f("set", "F-001", "--status", "open").err, /cannot be open without evidence/);
  put(dir, ".prodproof/evidence/F-001/unsigned.txt", "HTTP 200");
  assert.equal(f("set", "F-001", "--status", "open", "--evidence", ".prodproof/evidence/F-001/unsigned.txt").code, 0);
  assert.match(f("set", "F-001", "--status", "fixed").err, /red\.txt/);
  put(dir, ".prodproof/evidence/F-001/red.txt", "1 failed"); put(dir, ".prodproof/evidence/F-001/green.txt", "1 passed");
  assert.equal(f("set", "F-001", "--status", "fixed").code, 0);
  assert.equal(f("set", "F-001", "--status", "accepted").code, 1);
  f("add", "--surface", "deploy", "--severity", "accepted-risk", "--title", "Atlas open", "--location", "Atlas network access", "--scenario", "0.0.0.0/0 allowed");
  assert.match(f("set", "F-002", "--status", "withdrawn").err, /--reason is required/);
  assert.match(f("summary").out, /2 findings/);
});

test("audit and fix contracts", () => {
  const dir = app({ ".prodproof/test-results.json": { command: "x", exitCode: 0, failing: [] } });
  const f = (...a) => run("findings.mjs", [...a, "--dir", dir]);
  f("add", "--surface", "auth", "--severity", "important", "--title", "Open redirect", "--location", "app/auth/callback/route.ts:9", "--scenario", "?next=//evil.com redirects off-site");
  let m = check(dir, "audit").json.missing.join("\n");
  assert.match(m, /1 candidate finding\(s\) not yet verified/); assert.match(m, /audit-coverage\.json is missing/);
  put(dir, ".prodproof/evidence/F-001/redirect.txt", "302 → //evil.com");
  f("set", "F-001", "--status", "open", "--evidence", ".prodproof/evidence/F-001/redirect.txt");
  put(dir, ".prodproof/audit-coverage.json", { surfaces: [{ surface: "auth", tried: ["open redirect payloads"] }, { surface: "database", tried: ["probe-rls"] }, { surface: "payments", applicable: false }, { surface: "deploy", tried: ["verify-keys"] }, { surface: "platform", tried: ["npm audit"] }] });
  assert.equal(check(dir, "audit").code, 0);
  assert.match(check(dir, "fix").json.missing.join("\n"), /F-001 \(important\) is still open/);
  f("set", "F-001", "--status", "manual", "--reason", "needs the owner to change the allow-list in the dashboard");
  assert.equal(check(dir, "fix").code, 0);
});

test("report: verdict line required; HOLD forced while a critical is open", () => {
  const dir = app({ ".prodproof/MANUAL.md": "Nothing left to do by hand.", ".prodproof/READINESS.md": "# Readiness\n\nLooks good\n" });
  assert.match(check(dir, "report").json.missing[0], /Verdict/);
  put(dir, ".prodproof/READINESS.md", "# Readiness\n\n**Verdict: SHIP**\n");
  assert.equal(check(dir, "report").code, 0);
  put(dir, ".prodproof/findings.jsonl", JSON.stringify({ id: "F-001", surface: "database", severity: "critical", status: "open", title: "t", scenario: "s", location: "l", evidence: [] }) + "\n");
  assert.match(check(dir, "report").json.missing.join(), /must be HOLD/);
});

test("phase flow: begin, done refused until met, pause, status", () => {
  const dir = app({});
  assert.equal(run("contract.mjs", ["begin", "bogus", "--dir", dir]).code, 2);
  run("contract.mjs", ["begin", "grow", "--dir", dir]);
  assert.equal(run("contract.mjs", ["done", "grow", "--dir", dir]).code, 1);
  put(dir, ".prodproof/seo-report.md", "Lighthouse 98, see https://example.com/report for the run."); put(dir, ".prodproof/market.md", "Competitor pricing: https://example.com/pricing lists three tiers.");
  const d = run("contract.mjs", ["done", "grow", "--dir", dir, "--json"]);
  assert.equal(d.code, 0); assert.equal(d.json.next, "setup");
  const s = run("contract.mjs", ["status", "--dir", dir, "--json"]).json;
  assert.deepEqual(s.done, ["grow"]); assert.equal(s.phase, null);
});

test("skip: a phase that cannot run is recorded and the run moves on", () => {
  const dir = app({});
  assert.equal(run("contract.mjs", ["skip", "grow", "--dir", dir]).code, 2);
  const r = run("contract.mjs", ["skip", "grow", "market research needs web access", "--dir", dir, "--json"]);
  assert.equal(r.code, 0); assert.equal(r.json.next, "setup");
  const s = run("contract.mjs", ["status", "--dir", dir, "--json"]).json;
  assert.deepEqual(s.done, ["grow"]); assert.equal(s.skipped.grow, "market research needs web access");
  process.env.PRODPROOF_NO_OPEN = "1";
  const html = run("report.mjs", ["--dir", dir, "--json"]).json;
  assert.equal(html.counts.skip, 1);
});
