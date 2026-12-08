#!/usr/bin/env node
// Classifies every key in the app's env files and blocks unsafe setups. Never prints a secret value.
import { join, basename } from "node:path";
import { parseArgs, help, finish, writeJson, statePath, readText, envFiles, parseEnv, shape, decodeJwtPayload, isLocalHost, git, http, exists } from "./lib/util.mjs";

const args = parseArgs(process.argv.slice(2), { bool: ["live", "write"], multi: ["env"] });
help(args, `
Usage: verify-keys.mjs [--dir <app>] [--env <file>]... [--live] [--write] [--json]
Reads .env* files (not *.example) and reports, for every key it recognises, what it is and whether it is safe
to run tests against. Secret values are never printed.
  block  live Stripe/Clerk secret keys, secrets under NEXT_PUBLIC_*, secrets tracked by git, a prod-looking database
  warn   things to confirm (remote database, live publishable keys, weak auth secret)
--live   also calls each provider (read-only) to confirm the key works
--write  saves the report to .prodproof/keys.json
Exit code 1 when anything is blocked or a key is rejected by its provider.
`);

const PLACEHOLDER = /^(|x+|y+|changeme|change-me|todo|replace[-_ ]?me|your[-_ ].*|<.*>|\.\.\.|null|undefined|placeholder.*)$/i;
const SECRETISH_NAME = /(SECRET|PRIVATE|SERVICE_ROLE|PASSWORD|PASSWD|API_KEY|ACCESS_KEY)/;
const PUBLIC_OK_NAME = /(PUBLISHABLE|ANON|PUBLIC_KEY|SITE_KEY|DSN|MEASUREMENT|POSTHOG_KEY|MAPBOX)/;

/** Returns { provider, kind, mode, secret, level, message } for one env entry. */
export function classify(key, value) {
  const pub = /^(NEXT_PUBLIC|NUXT_PUBLIC|EXPO_PUBLIC|REACT_APP|GATSBY|VITE|PUBLIC)_/.test(key);
  const r = { provider: null, kind: null, mode: null, secret: false, level: "info", message: "" };
  const set = (o) => Object.assign(r, o);
  if (PLACEHOLDER.test(value.trim())) return set({ kind: "placeholder", message: "not set (placeholder)" });

  const jwt = value.startsWith("eyJ") ? decodeJwtPayload(value) : null;
  if (/^sk_live_/.test(value)) set({ provider: "stripe", kind: "secret key", mode: "live", secret: true, level: "block", message: "LIVE Stripe secret key. Use the test-mode key (sk_test_…) while testing." });
  else if (/^rk_live_/.test(value)) set({ provider: "stripe", kind: "restricted key", mode: "live", secret: true, level: "block", message: "LIVE Stripe restricted key. Use a test-mode key." });
  else if (/^(sk|rk)_test_/.test(value)) set({ provider: "stripe", kind: "secret key", mode: "test", secret: true, level: "ok", message: "Stripe test-mode secret key" });
  else if (/^pk_live_/.test(value) && /STRIPE/.test(key)) set({ provider: "stripe", kind: "publishable key", mode: "live", level: "warn", message: "Live Stripe publishable key: this env file is wired to live payments. Use pk_test_… here." });
  else if (/^pk_test_/.test(value) && /STRIPE/.test(key)) set({ provider: "stripe", kind: "publishable key", mode: "test", level: "ok", message: "Stripe test-mode publishable key" });
  else if (/^whsec_/.test(value)) set({ provider: "stripe", kind: "webhook signing secret", secret: true, level: "ok", message: "Stripe webhook signing secret" });
  else if (/^pk_live_/.test(value)) set({ provider: "clerk", kind: "publishable key", mode: "live", level: "warn", message: "Production Clerk publishable key: tests should use a development instance (pk_test_…)." });
  else if (/^pk_test_/.test(value)) set({ provider: "clerk", kind: "publishable key", mode: "test", level: "ok", message: "Clerk development publishable key" });
  else if (/^sb_secret_/.test(value) || jwt?.role === "service_role") set({ provider: "supabase", kind: "service-role key", secret: true, level: "ok", message: "Supabase service-role key (bypasses RLS: server only)" });
  else if (/^sb_publishable_/.test(value) || jwt?.role === "anon") set({ provider: "supabase", kind: "anon key", level: "ok", message: "Supabase anon key (public by design; RLS must do the protecting)" });
  else if (/^mongodb(\+srv)?:\/\//.test(value)) {
    let host = "", db = "";
    try { const u = new URL(value.replace(/^mongodb\+srv:/, "mongodb:")); host = u.hostname; db = u.pathname.replace(/^\//, ""); } catch {}
    const local = host && isLocalHost(host);
    set({ provider: "mongodb", kind: "connection string", mode: local ? "local" : "remote", secret: true, level: local ? "ok" : "warn",
      message: local ? "Local MongoDB" : `Remote MongoDB${db ? ` (database "${db}")` : ""}: confirm this is not production data.` });
    if (!local && /prod/i.test(db)) set({ level: "block", message: `MongoDB database "${db}" looks like production. Point this at a test database.` });
  }
  else if (/^postgres(ql)?:\/\//.test(value)) {
    let host = ""; try { host = new URL(value).hostname; } catch {}
    const local = host && isLocalHost(host);
    set({ provider: "postgres", kind: "connection string", mode: local ? "local" : "remote", secret: true, level: local ? "ok" : "warn", message: local ? "Local Postgres" : "Remote Postgres: confirm this is not production data." });
  }
  else if (/SUPABASE_URL$/.test(key) && /^https?:\/\//.test(value)) {
    let host = ""; try { host = new URL(value).hostname; } catch {}
    const local = isLocalHost(host);
    set({ provider: "supabase", kind: "project url", mode: local ? "local" : "remote", level: local ? "ok" : "warn", message: local ? "Local Supabase" : "Hosted Supabase project: confirm this is a test project, not production." });
  }
  else if (/-----BEGIN (RSA |EC )?PRIVATE KEY-----/.test(value)) set({ provider: /FIREBASE|GOOGLE|GCP/.test(key) ? "firebase" : null, kind: "private key", secret: true, level: "ok", message: "Private key (server only)" });
  else if (/^sk-ant-/.test(value)) set({ provider: "anthropic", kind: "api key", secret: true, level: "ok", message: "Anthropic API key" });
  else if (/^sk-[A-Za-z0-9_-]{20,}$/.test(value)) set({ provider: "openai", kind: "api key", secret: true, level: "ok", message: "OpenAI API key" });
  else if (/^re_[A-Za-z0-9_]{16,}$/.test(value)) set({ provider: "resend", kind: "api key", secret: true, level: "ok", message: "Resend API key" });
  else if (/^gh[pousr]_[A-Za-z0-9]{30,}$/.test(value)) set({ provider: "github", kind: "token", secret: true, level: "ok", message: "GitHub token" });
  else if (/^AKIA[0-9A-Z]{16}$/.test(value)) set({ provider: "aws", kind: "access key id", secret: true, level: "ok", message: "AWS access key id" });
  else if (/^https:\/\/[0-9a-f]+@[^/]*sentry\.io\//.test(value)) set({ provider: "sentry", kind: "dsn", level: "ok", message: "Sentry DSN (public by design)" });
  else if (/^(NEXTAUTH_SECRET|AUTH_SECRET|BETTER_AUTH_SECRET|SESSION_SECRET|JWT_SECRET)$/.test(key)) {
    const weak = value.length < 32;
    set({ provider: "auth", kind: "session secret", secret: true, level: weak ? "warn" : "ok", message: weak ? `Session secret is only ${value.length} characters: generate 32+ random bytes (openssl rand -base64 32).` : "Session secret" });
  }
  else if (key === "CRON_SECRET") set({ provider: "vercel", kind: "cron secret", secret: true, level: value.length < 16 ? "warn" : "ok", message: value.length < 16 ? "CRON_SECRET is short: use 16+ random characters." : "Cron secret" });
  else if (/CLERK_SECRET_KEY/.test(key)) set({ provider: "clerk", kind: "secret key", secret: true, level: "ok", message: "Clerk secret key" });
  else if (SECRETISH_NAME.test(key) && !PUBLIC_OK_NAME.test(key)) set({ kind: "secret (by name)", secret: true, level: "ok", message: "Unrecognised secret" });
  else return set({ kind: "config", message: "" });

  // Clerk secret keys share Stripe's sk_ prefix: go by the variable name.
  if (/CLERK/.test(key) && /^sk_(live|test)_/.test(value)) {
    const live = value.startsWith("sk_live_");
    set({ provider: "clerk", kind: "secret key", mode: live ? "live" : "test", secret: true, level: live ? "block" : "ok", message: live ? "PRODUCTION Clerk secret key. Use a development instance key (sk_test_…) while testing." : "Clerk development secret key" });
  }
  if (pub && r.secret) set({ level: "block", message: `${r.message.replace(/\.$/, "")}. It is under a public prefix (${key.match(/^(NEXT_PUBLIC|NUXT_PUBLIC|EXPO_PUBLIC|REACT_APP|GATSBY|VITE|PUBLIC)_/)[0]}…), so it is shipped to every browser. Rename it, rotate it, and use it only on the server.` });
  return r;
}

async function liveCheck(item, value, all) {
  const bearer = { headers: { Authorization: `Bearer ${value}` } };
  const verdict = (res, okNote) => res.status === 0 ? { live: "error", liveNote: `could not reach provider (${res.error})` }
    : res.ok ? { live: "valid", liveNote: okNote } : res.status === 401 || res.status === 403 ? { live: "invalid", liveNote: `provider rejected the key (HTTP ${res.status})` } : { live: "error", liveNote: `unexpected HTTP ${res.status}` };
  if (item.provider === "stripe" && item.kind === "secret key" && item.mode === "test") return verdict(await http("https://api.stripe.com/v1/balance", bearer), "accepted by Stripe (test mode)");
  if (item.provider === "clerk" && item.kind === "secret key" && item.mode === "test") return verdict(await http("https://api.clerk.com/v1/jwks", bearer), "accepted by Clerk");
  if (item.provider === "openai") return verdict(await http("https://api.openai.com/v1/models", bearer), "accepted by OpenAI");
  if (item.provider === "anthropic") return verdict(await http("https://api.anthropic.com/v1/models", { headers: { "x-api-key": value, "anthropic-version": "2023-06-01" } }), "accepted by Anthropic");
  if (item.provider === "resend") {
    const res = await http("https://api.resend.com/domains", bearer);
    if (res.status === 401 && /restricted/i.test(res.body)) return { live: "valid", liveNote: "accepted by Resend (send-only key)" };
    return verdict(res, "accepted by Resend");
  }
  if (item.provider === "supabase" && item.kind === "anon key") {
    const url = all.find((e) => /SUPABASE_URL$/.test(e.key) && /^https?:/.test(e.value))?.value;
    if (!url) return { live: "skipped", liveNote: "no Supabase URL found next to it" };
    const res = await http(new URL("/auth/v1/settings", url).href, { headers: { apikey: value } });
    const v = verdict(res, "accepted by Supabase");
    if (res.ok && res.json?.mailer_autoconfirm === true) v.liveNote += "; email confirmation is OFF for this project (anyone can sign up with any address)";
    return v;
  }
  return { live: "skipped", liveNote: "no read-only check for this kind of key" };
}

export async function verify(dir, { live = false, files } = {}) {
  const names = files?.length ? files : envFiles(dir);
  const tracked = new Set((git(dir, "ls-files") || "").split("\n").filter(Boolean));
  const ignored = (f) => git(dir, "check-ignore", "-q", f) !== null;
  const isRepo = git(dir, "rev-parse", "--is-inside-work-tree") === "true";
  const items = [], all = [], pending = [];
  for (const file of names) {
    const path = join(dir, file);
    if (!exists(path)) { items.push({ name: "(file)", file, level: "warn", message: "env file not found" }); continue; }
    for (const e of parseEnv(readText(path))) {
      const c = classify(e.key, e.value);
      all.push(e);
      if (c.kind === "config") continue;
      const item = { name: e.key, file, line: e.line, ...c, shape: c.kind === "placeholder" ? null : shape(e.value) };
      if (isRepo && c.secret && tracked.has(file) && !/fixture/.test(basename(file))) Object.assign(item, { level: "block", message: `${c.message.replace(/\.$/, "")}. ${file} is committed to git: remove it from the repo, rotate this key, and add ${file} to .gitignore.` });
      items.push(item);
      if (live && item.level !== "block" && c.kind !== "placeholder") pending.push([item, e.value]);
    }
    if (isRepo && !tracked.has(file) && !ignored(file)) items.push({ name: "(file)", file, level: "warn", message: `${file} is not in .gitignore: one "git add ." away from being committed.` });
  }
  for (const [item, value] of pending) {
    Object.assign(item, await liveCheck(item, value, all));
    if (item.live === "invalid") { item.level = "block"; item.message += ` The provider rejected it (${item.liveNote}).`; }
  }
  const names2 = new Set(all.map((e) => e.key));
  const stripeModes = new Set(items.filter((i) => i.provider === "stripe" && i.mode).map((i) => i.mode));
  if (stripeModes.size > 1) items.push({ name: "(stripe)", level: "block", message: "Stripe keys mix live and test mode in the same environment." });
  if (names2.has("STRIPE_SECRET_KEY") && !names2.has("STRIPE_WEBHOOK_SECRET")) items.push({ name: "STRIPE_WEBHOOK_SECRET", level: "warn", message: "Stripe is configured but there is no webhook signing secret: webhooks cannot be verified." });
  const count = (l) => items.filter((i) => i.level === l).length;
  return { files: names, live, items, summary: { block: count("block"), warn: count("warn"), ok: count("ok") }, safe: count("block") === 0 };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const report = await verify(args.dir, { live: args.live, files: args.env });
  if (args.write) writeJson(statePath(args.dir, "keys.json"), report);
  const icon = { block: "BLOCK", warn: "warn ", ok: "ok   ", info: "     " };
  const rows = report.items.filter((i) => i.kind !== "placeholder" || args.json).map((i) =>
    `${icon[i.level]}  ${String(i.name).padEnd(38)} ${i.file || ""}${i.line ? ":" + i.line : ""}\n       ${i.message}${i.shape ? `  [${i.shape}]` : ""}${i.liveNote ? `\n       live check: ${i.liveNote}` : ""}`);
  const text = [
    report.files.length ? `Checked ${report.files.join(", ")}` : "No env files found (.env, .env.local, …).",
    "", ...rows, "",
    report.safe ? `Safe to test: ${report.summary.ok} ok, ${report.summary.warn} to confirm.` : `NOT safe to test: ${report.summary.block} blocked. Fix the BLOCK items first.`,
    args.live ? "" : "Run with --live to also confirm each key is accepted by its provider.",
  ].join("\n");
  finish(args, report, text, report.safe ? 0 : 1);
}
