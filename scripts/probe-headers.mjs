#!/usr/bin/env node
// Security headers, cookie flags and crawl files for one URL. Read-only GET requests.
import { parseArgs, help, finish, fail, http, isLocalHost } from "./lib/util.mjs";

const args = parseArgs(process.argv.slice(2));
help(args, `
Usage: probe-headers.mjs --url <url> [--json]
Checks security headers, cookie flags, x-powered-by, robots.txt and sitemap.xml. Only sends GET requests.
`);

export async function probe(url) {
  const u = new URL(url), https = u.protocol === "https:", local = isLocalHost(u.hostname);
  let res = await http(u.href, { redirect: "follow" });
  if (res.status === 0) return { url, checks: [{ check: "reachable", level: "error", detail: `could not reach ${u.host} (${res.error})` }], summary: { important: 0, minor: 0, errors: 1 } };
  const H = (n) => res.headers.get(n);
  const checks = [];
  const add = (check, level, detail) => checks.push({ check, level, detail });
  const csp = H("content-security-policy");
  add("content-security-policy", csp ? "ok" : "important", csp ? "set" : "missing: nothing limits which scripts can run if an XSS slips in");
  if (https) add("strict-transport-security", H("strict-transport-security") ? "ok" : "important", H("strict-transport-security") ? "set" : "missing: browsers may still use plain http");
  else add("strict-transport-security", "skipped", "not served over https here; check the deployed URL");
  add("x-content-type-options", /nosniff/i.test(H("x-content-type-options") || "") ? "ok" : "minor", H("x-content-type-options") ? "set" : "missing: add nosniff");
  const framing = H("x-frame-options") || /frame-ancestors/i.test(csp || "");
  add("clickjacking", framing ? "ok" : "important", framing ? "framing restricted" : "missing x-frame-options / CSP frame-ancestors: the site can be embedded in a hostile page");
  add("referrer-policy", H("referrer-policy") ? "ok" : "minor", H("referrer-policy") ? "set" : "missing");
  add("permissions-policy", H("permissions-policy") ? "ok" : "minor", H("permissions-policy") ? "set" : "missing");
  if (H("x-powered-by")) add("x-powered-by", "minor", `advertises "${H("x-powered-by")}": set poweredByHeader: false`);
  const cookies = res.headers.getSetCookie?.() || [];
  for (const c of cookies) {
    const name = c.split("=")[0], sessionish = /sess|auth|token|sb-|clerk|next-auth|authjs/i.test(name);
    const miss = [!/;\s*httponly/i.test(c) && sessionish && "HttpOnly", https && !/;\s*secure/i.test(c) && "Secure", !/;\s*samesite=/i.test(c) && "SameSite"].filter(Boolean);
    if (miss.length) add(`cookie ${name}`, sessionish ? "important" : "minor", `missing ${miss.join(", ")}`);
  }
  if (/noindex/i.test(H("x-robots-tag") || "")) add("x-robots-tag", local ? "ok" : "important", "this page tells search engines not to index it");
  for (const [path, name] of [["/robots.txt", "robots.txt"], ["/sitemap.xml", "sitemap.xml"]]) {
    const r = await http(new URL(path, u.origin).href, { redirect: "follow" });
    add(name, r.ok ? "ok" : "minor", r.ok ? "present" : `HTTP ${r.status || r.error}`);
    if (r.ok && name === "robots.txt" && /^\s*disallow:\s*\/\s*$/im.test(r.body) && !/^\s*allow:/im.test(r.body)) add("robots.txt blocks everything", local ? "minor" : "important", "Disallow: / hides the whole site from search engines");
  }
  const n = (l) => checks.filter((c) => c.level === l).length;
  return { url, status: res.status, checks, summary: { important: n("important"), minor: n("minor"), errors: n("error") } };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!args.url) fail("--url is required", 2);
  try { new URL(args.url); } catch { fail(`Not a URL: ${args.url}`, 2); }
  const report = await probe(args.url);
  const text = report.checks.map((c) => `${c.level.toUpperCase().padEnd(10)} ${c.check}: ${c.detail}`).join("\n") + `\n\n${report.summary.important} important · ${report.summary.minor} minor`;
  finish(args, report, text, report.summary.important || report.summary.errors ? 1 : 0);
}
