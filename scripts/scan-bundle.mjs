#!/usr/bin/env node
// Looks for secrets that reached the browser: in the built client bundle and in public-prefixed env usage.
import { join, relative } from "node:path";
import { statSync } from "node:fs";
import { parseArgs, help, finish, readText, exists, walk, decodeJwtPayload, shape } from "./lib/util.mjs";

const args = parseArgs(process.argv.slice(2));
help(args, `
Usage: scan-bundle.mjs [--dir <app>] [--build-dir <dir>] [--json]
Scans the client bundle (found automatically for Next, Vite, Remix, Nuxt, SvelteKit and Astro builds, plus public/) for secret-shaped strings, and the source for
public-prefixed variables (NEXT_PUBLIC_, VITE_, PUBLIC_, NUXT_PUBLIC_, …) whose names look secret. Values are never printed. Build the app first for a full scan.
`);

const PATTERNS = [
  ["Stripe live secret key", /\b[sr]k_live_[A-Za-z0-9]{16,}/g],
  ["Stripe test secret key", /\b[sr]k_test_[A-Za-z0-9]{16,}/g],
  ["Stripe webhook secret", /\bwhsec_[A-Za-z0-9]{16,}/g],
  ["Supabase secret key", /\bsb_secret_[A-Za-z0-9_-]{16,}/g],
  ["Anthropic API key", /\bsk-ant-[A-Za-z0-9_-]{20,}/g],
  ["OpenAI API key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}/g],
  ["Resend API key", /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}/g],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{36,}/g],
  ["AWS access key", /\bAKIA[0-9A-Z]{16}\b/g],
  ["Database URL with password", /\b(?:mongodb(?:\+srv)?|postgres(?:ql)?):\/\/[^\s:"'`]+:[^\s@"'`]+@[^\s"'`]+/g],
  ["Private key", /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/g],
];
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g;
const SECRET_NAME = /\b(?:NEXT_PUBLIC|NUXT_PUBLIC|EXPO_PUBLIC|REACT_APP|GATSBY|VITE|PUBLIC)_[A-Z0-9_]*(SECRET|PRIVATE|SERVICE_ROLE|PASSWORD|WEBHOOK)[A-Z0-9_]*/g;
// Where each framework puts what the browser downloads.
const CLIENT_DIRS = [".next/static", "dist", "build/client", "build", ".output/public", ".svelte-kit/output/client", "out", ".vercel/output/static"];

export function scanText(text) {
  const hits = [];
  for (const [name, re] of PATTERNS) for (const m of text.matchAll(re)) hits.push({ kind: name, shape: shape(m[0]) });
  for (const m of text.matchAll(JWT)) if (decodeJwtPayload(m[0])?.role === "service_role") hits.push({ kind: "Supabase service-role key", shape: shape(m[0]) });
  return hits;
}

export function scan(dir, buildDir) {
  const findings = [], seen = new Set();
  const push = (file, kind, shp, where) => { const k = `${file}|${kind}|${shp}`; if (!seen.has(k)) { seen.add(k); findings.push({ file: relative(dir, file), kind, shape: shp, where }); } };
  const candidates = buildDir ? [join(buildDir, "static"), buildDir] : CLIENT_DIRS;
  const staticDir = join(dir, candidates.find((d) => exists(join(dir, d))) || candidates[0]);
  const built = exists(staticDir);
  let files = 0;
  for (const root of [staticDir, join(dir, "public")]) walk(root, (p) => {
    if (!/\.(js|mjs|json|html|map|txt|css)$/.test(p)) return;
    try { if (statSync(p).size > 8e6) return; } catch { return; }
    files++;
    for (const h of scanText(readText(p))) push(p, h.kind, h.shape, "client bundle");
  });
  for (const root of ["app", "src", "pages", "components", "lib", "routes", "server", "composables", "layouts"]) walk(join(dir, root), (p) => {
    if (!/\.(ts|tsx|js|jsx|mjs)$/.test(p)) return;
    const src = readText(p);
    for (const m of src.matchAll(SECRET_NAME)) push(p, `public env var with a secret-looking name: ${m[0]}`, null, "source");
    for (const h of scanText(src)) push(p, `${h.kind} hard-coded in source`, h.shape, "source");
  });
  return { built, filesScanned: files, findings };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const report = scan(args.dir, args.buildDir);
  const text = [
    report.built ? `Scanned ${report.filesScanned} bundle files.` : `No build output found: run the app's build first for a full scan. Source-only scan done.`,
    ...report.findings.map((f) => `CRITICAL  ${f.file}\n          ${f.kind}${f.shape ? `  [${f.shape}]` : ""}  (${f.where})`),
    report.findings.length ? `\n${report.findings.length} secret(s) reachable from the browser or the repo. Rotate each one after removing it.` : "No secrets found in what the browser can download.",
  ].join("\n");
  finish(args, report, text, report.findings.length ? 1 : 0);
}
