import { test } from "node:test";
import assert from "node:assert/strict";
import { app, run, runAsync, server, jwt } from "./helpers.mjs";
import { sign } from "../scripts/probe-webhook.mjs";
import { createHmac } from "node:crypto";

test("probe-rls: leaking table is critical, protected and hidden tables are ok, empty is inconclusive", async () => {
  const s = await server((req) => {
    const u = new URL(req.url, "http://x"); const t = u.pathname.split("/").pop();
    if (req.headers.apikey !== "anon-key") return { status: 401, body: { message: "no key" } };
    if (req.method === "POST") return t === "clients" ? { status: 201, body: [{ id: 7 }] } : t === "invoices" ? { status: 400, body: { code: "23502" } } : { status: 401, body: { code: "42501" } };
    if (req.method === "DELETE") return { status: 204, body: "" };
    if (t === "invoices") return u.searchParams.get("user_id") ? { body: [{ id: 1, user_id: "A" }] } : { body: [{ id: 1, user_id: "A", total: 10 }] };
    if (t === "projects") return { body: [] };
    if (t === "secrets") return { status: 404, body: { code: "PGRST205" } };
    return { status: 401, body: { code: "42501" } };
  });
  try {
    const dir = app({ "supabase/migrations/001.sql": "create table public.invoices (id int);\ncreate table if not exists projects(id int);\n-- create table commented_out (id int);\ncreate table clients (id int); create table secrets (id int); create table old (id int); drop table old;" });
    const r = await runAsync("probe-rls.mjs", ["--dir", dir, "--url", s.url, "--anon", "anon-key", "--jwt-b", "tokB", "--owner-col", "user_id", "--a-id", "A", "--write-probes", "--json"]);
    assert.equal(r.code, 1);
    const by = Object.fromEntries(r.json.tables.map((t) => [t.table, Object.fromEntries(t.checks.map((c) => [c.check, c.level]))]));
    assert.deepEqual(Object.keys(by).sort(), ["clients", "invoices", "projects", "secrets"]);
    assert.equal(by.invoices["anon select"], "critical"); assert.equal(by.invoices["user B reads user A"], "critical"); assert.equal(by.invoices["anon insert"], "important");
    assert.equal(by.projects["anon select"], "inconclusive"); assert.equal(by.secrets["anon select"], "ok");
    assert.equal(by.clients["anon insert"], "critical"); assert.equal(by.clients.cleanup, "ok");
  } finally { await s.close(); }
});

test("probe-rls: reads URL and key from env files, refuses remote hosts", () => {
  const dir = app({ ".env.local": `NEXT_PUBLIC_SUPABASE_URL=https://abcd.supabase.co\nNEXT_PUBLIC_SUPABASE_ANON_KEY=${jwt({ role: "anon" })}\n` });
  const r = run("probe-rls.mjs", ["--dir", dir, "--tables", "invoices"]);
  assert.equal(r.code, 2); assert.match(r.err, /only local targets/);
  assert.equal(run("probe-rls.mjs", ["--dir", app({})]).code, 2);
});

test("probe-webhook: an endpoint that skips verification is critical", async () => {
  const s = await server(() => ({ status: 200, body: { received: true } }));
  try {
    const r = await runAsync("probe-webhook.mjs", ["--url", s.url + "/api/stripe/webhook", "--json"]);
    assert.equal(r.code, 1); assert.equal(r.json.summary.critical, 2);
  } finally { await s.close(); }
});

test("probe-webhook: a correct endpoint passes all four checks", async () => {
  const secret = "whsec_" + "k".repeat(32);
  const s = await server((req, body) => {
    const m = /^t=(\d+),v1=([0-9a-f]+)$/.exec(req.headers["stripe-signature"] || "");
    if (!m) return { status: 400 };
    if (Math.abs(Date.now() / 1000 - Number(m[1])) > 300) return { status: 400 };
    return createHmac("sha256", secret).update(`${m[1]}.${body}`).digest("hex") === m[2] ? { status: 200 } : { status: 400 };
  });
  try {
    const r = await runAsync("probe-webhook.mjs", ["--url", s.url, "--secret", secret, "--json"]);
    assert.equal(r.code, 0, r.out); assert.deepEqual(r.json.checks.map((c) => c.level), ["ok", "ok", "ok", "ok"]);
    assert.match(sign("{}", secret, 1700000000), /^t=1700000000,v1=[0-9a-f]{64}$/);
    assert.equal(run("probe-webhook.mjs", ["--url", "https://example.com/api/webhook"]).code, 2);
  } finally { await s.close(); }
});

test("probe-headers: flags missing headers and weak cookies, passes a hardened site", async () => {
  const bare = await server((req) => req.url === "/" ? { headers: { "content-type": "text/html", "x-powered-by": "Next.js", "set-cookie": "session=abc; Path=/" }, body: "<html>" } : { status: 404 });
  const good = await server((req) => req.url === "/robots.txt" ? { headers: { "content-type": "text/plain" }, body: "User-agent: *\nAllow: /" } : { headers: { "content-type": "text/html", "content-security-policy": "default-src 'self'; frame-ancestors 'none'", "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin", "permissions-policy": "camera=()", "set-cookie": "session=abc; Path=/; HttpOnly; SameSite=Lax" }, body: "<html>" });
  try {
    const a = await runAsync("probe-headers.mjs", ["--url", bare.url, "--json"]);
    assert.equal(a.code, 1);
    const lv = Object.fromEntries(a.json.checks.map((c) => [c.check, c.level]));
    assert.equal(lv["content-security-policy"], "important"); assert.equal(lv.clickjacking, "important"); assert.equal(lv["cookie session"], "important"); assert.equal(lv["x-powered-by"], "minor"); assert.equal(lv["robots.txt"], "minor");
    const b = await runAsync("probe-headers.mjs", ["--url", good.url, "--json"]);
    assert.equal(b.code, 0, b.out); assert.equal(b.json.summary.important, 0);
  } finally { await bare.close(); await good.close(); }
});
