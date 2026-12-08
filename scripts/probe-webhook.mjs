#!/usr/bin/env node
// Stripe webhook probe: checks the endpoint refuses events it cannot verify.
import { createHmac } from "node:crypto";
import { parseArgs, help, finish, fail, requireLocal, http } from "./lib/util.mjs";

const args = parseArgs(process.argv.slice(2), { bool: ["allowRemote"] });
help(args, `
Usage: probe-webhook.mjs --url <webhook url> [--secret whsec_…] [--allow-remote] [--json]
Sends harmless fake events (type "prodproof.probe") to a Stripe webhook route:
  no signature          must be refused (4xx)
  wrong signature       must be refused
  stale timestamp       must be refused (replay protection)   [needs --secret]
  valid signature       must be accepted (2xx)                [needs --secret]
A 2xx on any of the first three means anyone can forge payment events.
Local URLs only unless --allow-remote. Never point this at production.
`);

export function sign(payload, secret, t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex")}`;
}

export async function probe(url, secret) {
  const payload = JSON.stringify({ id: `evt_probe_${Date.now()}`, object: "event", api_version: "2025-01-01", type: "prodproof.probe", livemode: false, created: Math.floor(Date.now() / 1000), data: { object: { id: "probe", object: "probe" } } });
  const send = (sig) => http(url, { method: "POST", headers: { "Content-Type": "application/json", ...(sig ? { "Stripe-Signature": sig } : {}) }, body: payload });
  const checks = [];
  const refuse = (name, res) => checks.push(res.status === 0 ? { check: name, level: "error", detail: `could not reach the endpoint (${res.error})` }
    : res.status >= 200 && res.status < 300 ? { check: name, level: "critical", detail: `accepted with HTTP ${res.status}: forged events are processed` }
    : res.status >= 500 ? { check: name, level: "important", detail: `HTTP ${res.status}: the handler crashes on a bad event instead of refusing it (Stripe will retry for days)` }
    : res.status === 404 || res.status === 405 ? { check: name, level: "error", detail: `HTTP ${res.status}: is this the webhook route?` }
    : { check: name, level: "ok", detail: `refused (HTTP ${res.status})` });
  refuse("no signature", await send(null));
  refuse("wrong signature", await send(sign(payload, "whsec_not_the_real_secret")));
  if (secret) {
    refuse("stale timestamp", await send(sign(payload, secret, Math.floor(Date.now() / 1000) - 3600)));
    const ok = await send(sign(payload, secret));
    checks.push(ok.status >= 200 && ok.status < 300 ? { check: "valid signature", level: "ok", detail: `accepted (HTTP ${ok.status})` }
      : { check: "valid signature", level: "important", detail: `a correctly signed event got HTTP ${ok.status || ok.error}: wrong secret, the body is parsed before verification (use the raw body), or unknown event types make the handler fail` });
  }
  const n = (l) => checks.filter((c) => c.level === l).length;
  return { url, signed: Boolean(secret), checks, summary: { critical: n("critical"), important: n("important"), errors: n("error") } };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!args.url) fail("--url is required (e.g. http://localhost:3000/api/stripe/webhook)", 2);
  requireLocal(args.url, args.allowRemote);
  if (args.secret && !args.secret.startsWith("whsec_")) fail("--secret should be the webhook signing secret (whsec_…), e.g. the one `stripe listen` prints.", 2);
  const report = await probe(args.url, args.secret);
  const text = report.checks.map((c) => `${c.level.toUpperCase().padEnd(10)} ${c.check}: ${c.detail}`).join("\n") +
    (report.signed ? "" : "\n\nPass --secret whsec_… to also test replay protection and a correctly signed event.") +
    "\nNot covered here: duplicate and out-of-order real events. Use `stripe trigger` and check the database after each.";
  finish(args, report, text, report.summary.critical || report.summary.important || report.summary.errors ? 1 : 0);
}
