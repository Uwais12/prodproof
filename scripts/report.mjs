#!/usr/bin/env node
// Builds .prodproof/report.html: one page showing everything that passed, failed or was not checked. --open shows it.
import { join } from "node:path";
import { writeFileSync, mkdirSync } from "node:fs";
import { spawn } from "node:child_process";
import { parseArgs, help, finish, readJson, readText, statePath, exists } from "./lib/util.mjs";
import { loadState, loadFindings, PHASES } from "./contract.mjs";

const AREAS = ["keys", "flows", "auth", "database", "payments", "deploy", "platform", "performance", "seo"];
const AREA_NAME = { keys: "Keys and secrets", flows: "User flows and tests", auth: "Login and access", database: "Database", payments: "Payments", deploy: "Deploy", platform: "Platform", performance: "Performance", seo: "SEO" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** Collects every result into rows: { area, status: fail|warn|pass|fixed|skip, title, detail, where, id } */
export function collect(dir) {
  const P = (...p) => statePath(dir, ...p);
  const rows = [], add = (r) => rows.push(r);
  const stack = readJson(P("stack.json")), keys = readJson(P("keys.json")), quick = readJson(P("quick.json"));
  const cov = readJson(P("audit-coverage.json")), uc = readJson(P("use-cases.json")), results = readJson(P("test-results.json"));
  const findings = loadFindings(dir).filter((f) => !f.__bad), state = loadState(dir);

  for (const k of keys?.items || []) {
    if (k.kind === "placeholder" || k.level === "info") continue;
    add({ area: "keys", status: k.level === "block" ? "fail" : k.level === "warn" ? "warn" : "pass", title: k.name, detail: k.message + (k.liveNote ? ` Live check: ${k.liveNote}.` : ""), where: k.file ? `${k.file}${k.line ? ":" + k.line : ""}` : "" });
  }
  for (const c of quick?.checks || []) if (c.area !== "keys" || !keys) add({ area: c.area, status: c.status, title: c.name, detail: c.detail, where: c.where || "" });
  const SEV = { critical: "fail", important: "fail", minor: "warn", "accepted-risk": "warn" };
  for (const f of findings) {
    if (f.status === "withdrawn") continue;
    const status = f.status === "fixed" ? "fixed" : f.status === "accepted" ? "warn" : f.status === "candidate" ? "warn" : SEV[f.severity] || "warn";
    const note = { candidate: "Suspected, not yet reproduced.", open: "", fixed: "Fixed, with before and after proof.", accepted: `Accepted risk${f.reason ? ": " + f.reason : "."}`, manual: `Needs you${f.reason ? ": " + f.reason : "."} See MANUAL.md.` }[f.status] || "";
    add({ area: AREAS.includes(f.surface) ? f.surface : "platform", status, id: f.id, sev: f.severity, title: f.title, detail: [f.scenario, note, f.status === "open" && f.fix ? `Fix: ${f.fix}` : ""].filter(Boolean).join(" "), where: f.location });
  }
  for (const s of cov?.surfaces || []) {
    if (s.applicable === false) { add({ area: s.surface, status: "skip", title: "Not applicable to this app", detail: s.reason || "" }); continue; }
    for (const t of s.tried || []) add({ area: AREAS.includes(s.surface) ? s.surface : "platform", status: "pass", title: t, detail: "Tried; nothing found beyond the findings listed." });
  }
  const failing = new Set(results?.failing || []);
  for (const c of uc?.cases || []) {
    if (!(c.tests || []).length) add({ area: "flows", status: "skip", title: `${c.id} ${c.title}`, detail: "No test written yet." });
    else if (results) add({ area: "flows", status: failing.has(c.id) ? "fail" : "pass", title: `${c.id} ${c.title}`, detail: failing.has(c.id) ? "Test is failing." : "Test passes.", where: c.tests[0] });
  }
  const verdictLine = /Verdict:\**\s*\**(SHIP|FIX THEN SHIP|HOLD)/.exec(readText(P("READINESS.md")));
  const n = (s) => rows.filter((r) => r.status === s).length;
  const counts = { fail: n("fail"), warn: n("warn"), pass: n("pass"), fixed: n("fixed"), skip: n("skip") };
  const full = state.done.includes("audit");
  const verdict = verdictLine ? verdictLine[1] : counts.fail ? (full ? "HOLD" : "PROBLEMS FOUND") : rows.length === 0 ? "NOTHING CHECKED YET" : full ? "NO BLOCKERS FOUND" : "NO BLOCKERS IN WHAT WAS CHECKED";
  const covered = new Set(rows.filter((r) => r.status !== "skip").map((r) => r.area));
  const notChecked = AREAS.filter((a) => !covered.has(a) && !(a === "payments" && stack && !stack.payments?.length));
  return { app: stack?.name || uc?.app || "", stack, state, rows, counts, verdict, final: Boolean(verdictLine), notChecked, phases: PHASES.map((p) => ({ id: p, done: state.done.includes(p), current: state.phase === p })), generatedAt: new Date().toISOString() };
}

export function render(d) {
  const ICON = { fail: "✕", warn: "!", pass: "✓", fixed: "✓", skip: "–" }, WORD = { fail: "Problem", warn: "Check", pass: "Passed", fixed: "Fixed", skip: "Not checked" };
  const order = { fail: 0, warn: 1, fixed: 2, pass: 3, skip: 4 };
  const good = /^(SHIP|NO BLOCKERS)/.test(d.verdict), bad = /HOLD|PROBLEMS/.test(d.verdict);
  const section = (a) => {
    const rs = d.rows.filter((r) => r.area === a).sort((x, y) => order[x.status] - order[y.status]);
    if (!rs.length) return "";
    const c = (s) => rs.filter((r) => r.status === s).length;
    const sum = [c("fail") && `${c("fail")} problem${c("fail") > 1 ? "s" : ""}`, c("warn") && `${c("warn")} to check`, c("fixed") && `${c("fixed")} fixed`, c("pass") && `${c("pass")} passed`].filter(Boolean).join(" · ");
    return `<section class="area ${c("fail") ? "has-fail" : c("warn") ? "has-warn" : "ok"}" id="${a}"><h2>${esc(AREA_NAME[a])}<span>${esc(sum)}</span></h2>${rs.map((r) =>
      `<div class="row ${r.status}"><span class="ic" title="${WORD[r.status]}">${ICON[r.status]}</span><div><div class="t">${r.id ? `<b class="id">${esc(r.id)}</b>` : ""}${esc(r.title)}${r.sev && r.status === "fail" ? `<em>${esc(r.sev)}</em>` : ""}</div>${r.detail ? `<div class="d">${esc(r.detail)}</div>` : ""}${r.where ? `<code>${esc(r.where)}</code>` : ""}</div><span class="w">${WORD[r.status]}</span></div>`).join("")}</section>`;
  };
  const stackLine = d.stack ? [d.stack.framework, ...(d.stack.db || []), ...(d.stack.auth || []), ...(d.stack.payments || []), d.stack.host].filter(Boolean).join(" · ") : "";
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>prodproof report${d.app ? " · " + esc(d.app) : ""}</title>
<style>
:root{color-scheme:light dark;--bg:light-dark(#f6f5f2,#101210);--panel:light-dark(#fff,#181b18);--ink:light-dark(#111,#f1f1ee);--muted:light-dark(#6f6c66,#a3a59f);--hair:light-dark(rgba(17,17,17,.1),rgba(255,255,255,.12));--pass:light-dark(#0b8a5e,#4ade9a);--fail:light-dark(#d4492b,#ff7a5c);--warn:light-dark(#a86a00,#f3c14b);--passbg:light-dark(#e8f7ee,#122218);--failbg:light-dark(#fdeee9,#2a1712);--warnbg:light-dark(#fbf3df,#2a2210)}
*{box-sizing:border-box;min-width:0}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 Inter,system-ui,-apple-system,"Segoe UI",sans-serif;overflow-x:clip}
.wrap{max-width:1040px;margin:0 auto;padding:clamp(20px,4vw,48px) max(4vw,16px)}
header{display:grid;gap:18px}.brand{display:flex;gap:10px;align-items:center;font-weight:800;letter-spacing:-.03em;font-size:18px}.mark{width:24px;height:24px}
h1{font-size:clamp(30px,5vw,46px);line-height:1.06;letter-spacing:-.03em;margin:0;text-wrap:balance}
.verdict{display:inline-block;font-weight:800;letter-spacing:.04em;padding:8px 16px;border-radius:10px;font-size:15px;white-space:nowrap}
.verdict.good{background:var(--passbg);color:var(--pass)}.verdict.bad{background:var(--failbg);color:var(--fail)}.verdict.mid{background:var(--warnbg);color:var(--warn)}
.meta{color:var(--muted);font-size:14.5px}
.tally{display:grid;grid-template-columns:repeat(auto-fit,minmax(9em,1fr));gap:12px;margin:8px 0 4px}
.tally a{background:var(--panel);border:1px solid var(--hair);border-radius:14px;padding:14px 16px;text-decoration:none;color:inherit}
.tally b{display:block;font-size:34px;line-height:1.1;letter-spacing:-.04em}.tally span{color:var(--muted);font-size:14px}
.tally .f b{color:var(--fail)}.tally .p b{color:var(--pass)}.tally .w b{color:var(--warn)}
.phases{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:13.5px;color:var(--muted)}.phases .done{color:var(--pass)}.phases .cur{color:var(--ink);font-weight:600}
.area{background:var(--panel);border:1px solid var(--hair);border-radius:16px;margin-top:18px;overflow:hidden}
.area h2{font-size:19px;letter-spacing:-.015em;margin:0;padding:16px 20px;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:baseline}
.area h2 span{font-size:13.5px;font-weight:500;color:var(--muted)}.area.has-fail h2 span{color:var(--fail)}
.row{display:grid;grid-template-columns:28px minmax(0,1fr) auto;gap:12px;padding:12px 20px;border-top:1px solid var(--hair);align-items:start}
.ic{width:24px;height:24px;border-radius:50%;display:grid;place-items:center;font-size:13px;font-weight:800;margin-top:1px}
.fail .ic{background:var(--failbg);color:var(--fail)}.warn .ic{background:var(--warnbg);color:var(--warn)}.pass .ic,.fixed .ic{background:var(--passbg);color:var(--pass)}.skip .ic{background:var(--hair);color:var(--muted)}
.t{font-weight:600}.t em{font-style:normal;font-size:12px;font-weight:700;color:var(--fail);margin-left:8px;text-transform:uppercase;letter-spacing:.04em}.id{font:600 12.5px ui-monospace,Menlo,monospace;color:var(--muted);margin-right:8px}
.d{color:var(--muted);font-size:14.5px;margin-top:2px}.pass .t,.skip .t{font-weight:500}
code{display:inline-block;font:12.5px ui-monospace,Menlo,monospace;color:var(--muted);margin-top:4px;overflow-wrap:anywhere}
.w{font-size:12.5px;color:var(--muted);white-space:nowrap;padding-top:3px}.fail .w{color:var(--fail)}.fixed .w{color:var(--pass)}
.note{margin-top:18px;padding:14px 18px;border-radius:14px;background:var(--warnbg);color:var(--ink);font-size:14.5px}
footer{color:var(--muted);font-size:13.5px;margin-top:28px}
@media(max-width:560px){.row{grid-template-columns:28px minmax(0,1fr)}.w{display:none}}
</style></head><body><div class="wrap">
<header>
<div class="brand"><svg class="mark" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="#12b76a"/><path d="M19 33 28 42 45 23" fill="none" stroke="#0b2a1c" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>prodproof</div>
<div><span class="verdict ${good ? "good" : bad ? "bad" : "mid"}">${esc(d.verdict)}</span></div>
<h1>${d.app ? esc(d.app) + ": " : ""}${d.counts.fail ? `${d.counts.fail} problem${d.counts.fail > 1 ? "s" : ""} to fix before you ship` : d.rows.length ? "nothing blocking in what was checked" : "no results yet"}</h1>
<div class="meta">${esc(stackLine)}${stackLine ? " · " : ""}${d.final ? "Full audit" : d.state.done.length ? "Audit in progress" : "Quick check"} · ${esc(d.generatedAt.slice(0, 16).replace("T", " "))} UTC</div>
<div class="tally"><a class="f" href="#top"><b>${d.counts.fail}</b><span>problems</span></a><a class="w" href="#top"><b>${d.counts.warn}</b><span>to check</span></a><a class="p" href="#top"><b>${d.counts.fixed}</b><span>fixed, with proof</span></a><a class="p" href="#top"><b>${d.counts.pass}</b><span>passed</span></a></div>
${d.state.startedAt ? `<div class="phases">${d.phases.map((p) => `<span class="${p.done ? "done" : p.current ? "cur" : ""}">${p.done ? "✓ " : p.current ? "▸ " : ""}${p.id}</span>`).join("")}</div>` : ""}
</header>
<main id="top">${AREAS.map(section).join("")}
${d.notChecked.length ? `<div class="note"><b>Not checked yet:</b> ${d.notChecked.map((a) => esc(AREA_NAME[a])).join(", ")}. ${d.final ? "" : "The quick check only covers what can be read without running your app. Run the full audit for the rest."}</div>` : ""}
</main>
<footer>Generated by prodproof from the files in <code>.prodproof/</code>. Passed means "tried and nothing found", not a guarantee. Not a penetration test or legal advice.</footer>
</div></body></html>`;
}

/** Keeps generated, machine-specific files out of the app's git history. */
export function ensureIgnore(dir) {
  const p = statePath(dir, ".gitignore");
  if (!exists(p)) { mkdirSync(statePath(dir), { recursive: true }); writeFileSync(p, "report.html\nquick.json\nkeys.json\nevidence/\ntmp/\n"); }
}

export function openFile(path) {
  if (process.env.CI || process.env.PRODPROOF_NO_OPEN) return false;
  const [cmd, args] = process.platform === "darwin" ? ["open", [path]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", path]] : ["xdg-open", [path]];
  try { spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref(); return true; } catch { return false; }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = parseArgs(process.argv.slice(2), { bool: ["open"] });
  help(args, `
Usage: report.mjs [--dir <app>] [--open] [--json]
Writes .prodproof/report.html from everything prodproof has recorded so far: what passed, what failed, what was fixed,
what is still to check. --open shows it in your browser.
`);
  const data = collect(args.dir), out = statePath(args.dir, "report.html");
  ensureIgnore(args.dir);
  writeFileSync(out, render(data));
  const opened = args.open ? openFile(out) : false;
  finish(args, { path: out, verdict: data.verdict, counts: data.counts, notChecked: data.notChecked, opened },
    `${data.verdict}: ${data.counts.fail} problems · ${data.counts.warn} to check · ${data.counts.fixed} fixed · ${data.counts.pass} passed\nReport: ${out}${opened ? " (opened in your browser)" : ""}`);
}
