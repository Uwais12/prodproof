#!/usr/bin/env node
// The mechanical part of the quick check, in one command: stack, keys, leaked secrets, database rules on paper,
// dependencies, and (with --url) security headers. Writes .prodproof/quick.json and the HTML report.
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import { parseArgs, help, finish, writeJson, statePath, readText, exists, isLocalHost } from "./lib/util.mjs";
import { detect } from "./detect-stack.mjs";
import { verify } from "./verify-keys.mjs";
import { scan } from "./scan-bundle.mjs";
import { tablesFromMigrations } from "./probe-rls.mjs";
import { probe as headers } from "./probe-headers.mjs";
import { collect, render, openFile, ensureIgnore, summary, fixPrompt } from "./report.mjs";
import { readdirSync } from "node:fs";

/** Tables created in supabase/migrations that never get row-level security switched on. */
export function rlsOnPaper(dir) {
  let sql = "";
  try { for (const f of readdirSync(join(dir, "supabase/migrations")).filter((x) => x.endsWith(".sql")).sort()) sql += readText(join(dir, "supabase/migrations", f)).replace(/--.*$/gm, "") + "\n"; } catch { return null; }
  const tables = tablesFromMigrations(dir);
  const on = (t) => new RegExp(`alter\\s+table\\s+(?:only\\s+)?(?:if\\s+exists\\s+)?(?:"?public"?\\.)?"?${t}"?\\s+enable\\s+row\\s+level\\s+security`, "i").test(sql);
  // Every policy on the table whose condition is literally true: who it applies to and for which commands.
  const open = (t) => [...sql.matchAll(new RegExp(`create\\s+policy\\s+("[^"]*"|\\S+)\\s+on\\s+(?:"?public"?\\.)?"?${t}"?\\b([^;]*)`, "gi"))]
    .filter((m) => /(using|with\s+check)\s*\(\s*true\s*\)/i.test(m[2]))
    .map((m) => {
      const cmd = (/\bfor\s+(select|insert|update|delete|all)\b/i.exec(m[2])?.[1] || "all").toLowerCase();
      const roles = (/\bto\s+([a-z_, ]+?)(?=\s+(using|with)\b|$)/i.exec(m[2])?.[1] || "public").toLowerCase().split(",").map((r) => r.trim());
      const signedInOnly = roles.every((r) => r === "authenticated" || r === "service_role");
      return { name: m[1].replace(/"/g, ""), cmd, signedInOnly, level: cmd === "select" && signedInOnly ? "warn" : "fail" };
    });
  return tables.map((t) => { const policies = open(t); return { table: t, rls: on(t), openPolicy: policies.some((p) => p.level === "fail"), openPolicies: policies }; });
}

export async function quick(dir, { url, audit = true } = {}) {
  const checks = [], add = (area, status, name, detail, where, fix) => checks.push({ area, status, name, detail, where, fix });
  const stack = detect(dir); writeJson(statePath(dir, "stack.json"), stack);
  const keys = await verify(dir); writeJson(statePath(dir, "keys.json"), keys);
  if (!keys.files.length) add("keys", "skip", "Env files", "No .env files found to check.");
  const bundle = scan(dir);
  if (bundle.findings.length) for (const f of bundle.findings) add("deploy", "fail", f.kind, `Reachable from the ${f.where}.`, f.file, "Read it only on the server (no public prefix, no client component), then rotate the key: the old one must be treated as leaked.");
  else add("deploy", bundle.built ? "pass" : "warn", "Secrets in the browser bundle", bundle.built ? `None found in ${bundle.filesScanned} bundle files.` : "No build output found, so only the source was scanned. Build the app and re-run for a full scan.");
  const rls = stack.db.includes("supabase") ? rlsOnPaper(dir) : null;
  if (rls) for (const t of rls) {
    if (!t.rls) add("database", "fail", `Table "${t.table}" has no row-level security`, "Anyone with the public key can read and write it.", "supabase/migrations", `Add a migration: alter table ${t.table} enable row level security; then policies that compare auth.uid() with the owner column for select, insert, update and delete.`);
    else if (t.openPolicies.length) for (const p of t.openPolicies) {
      const who = p.signedInOnly ? "every signed-in user" : "anyone, signed in or not,", what = p.cmd === "select" ? "read every row" : p.cmd === "all" ? "read and change every row" : `${p.cmd} any row`;
      if (p.level === "warn") add("database", "warn", `Table "${t.table}": every signed-in user can read every row`, `Policy "${p.name}" is for select, to authenticated, using (true). That is right for shared reference data and wrong for anything personal: check which this is.`, "supabase/migrations");
      else add("database", "fail", `Table "${t.table}": ${who} can ${what}`, `Policy "${p.name}" uses a condition that is always true, so row-level security lets everything through.`, "supabase/migrations", `Replace the always-true condition with one on the owner, e.g. using (auth.uid() = user_id), in a new migration. If the table is meant to be public, limit the policy to select.`);
    }
    else add("database", "pass", `Table "${t.table}" has row-level security`, "Enabled, with no wide-open policy. Read from the migrations, not proven against a running database.");
  }
  if (audit && exists(join(dir, "package-lock.json"))) {
    try {
      let out = "";
      try { out = execFileSync("npm", ["audit", "--json", "--omit=dev"], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 45000 }); } catch (e) { out = e.stdout || ""; }
      const report = JSON.parse(out), v = report.metadata?.vulnerabilities;
      if (v) {
        const bad = (v.critical || 0) + (v.high || 0);
        const names = Object.values(report.vulnerabilities || {}).filter((x) => x.severity === "critical" || x.severity === "high").map((x) => `${x.name} (${x.severity})`).slice(0, 6).join(", ");
        add("platform", bad ? "fail" : v.moderate ? "warn" : "pass", "Dependencies with known vulnerabilities", bad ? `${v.critical || 0} critical and ${v.high || 0} high in what ships to production: ${names}.` : v.moderate ? `${v.moderate} moderate, none high or critical.` : "None reported by npm audit.", "package-lock.json", bad ? "Run npm audit to see the advisories, then npm audit fix; check the changelog before accepting a major version bump." : "");
      }
    } catch { add("platform", "skip", "Dependencies with known vulnerabilities", "npm audit could not run here."); }
  }
  if (!stack.tests.length) add("flows", "warn", "No tests", "No test runner is installed, so nothing checks your user flows.");
  if (!stack.ci) add("deploy", "warn", "No CI", "Nothing runs checks before a deploy.");
  if (url) {
    const h = await headers(url);
    for (const c of h.checks) if (c.level !== "skipped") add(c.check === "robots.txt" || c.check === "sitemap.xml" ? "seo" : "platform", c.level === "ok" ? "pass" : c.level === "important" ? "fail" : c.level === "error" ? "skip" : "warn", c.check, c.detail, url);
  }
  const result = { url: url || null, checks };
  writeJson(statePath(dir, "quick.json"), result);
  return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = parseArgs(process.argv.slice(2), { bool: ["open", "noAudit"] });
  help(args, `
Usage: quick.mjs [--dir <app>] [--url <running app url>] [--open] [--no-audit] [--json]
Runs every check that needs no running app (stack, keys, leaked secrets, Supabase rules as written, npm audit),
plus security headers when you pass --url. Changes nothing in your code. Writes .prodproof/quick.json and
.prodproof/report.html; --open shows the report in your browser.
`);
  if (args.url) { try { new URL(args.url); } catch { process.stderr.write(`Not a URL: ${args.url}\n`); process.exit(2); } }
  await quick(args.dir, { url: args.url, audit: !args.noAudit });
  const data = collect(args.dir), out = statePath(args.dir, "report.html");
  ensureIgnore(args.dir); writeFileSync(out, render(data));
  const opened = args.open ? openFile(out) : false;
  finish(args, { path: out, verdict: data.verdict, counts: data.counts, notChecked: data.notChecked, opened, fixPrompt: fixPrompt(data) },
    summary(data, out) + (opened ? "\n(opened in your browser)" : ""), data.counts.fail ? 1 : 0);
}
