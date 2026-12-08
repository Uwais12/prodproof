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
    add({ area: "keys", status: k.level === "block" ? "fail" : k.level === "warn" ? "warn" : "pass", title: k.level === "block" ? `${k.name}: ${k.kind || "key"} is not safe` : k.name, detail: k.message + (k.liveNote ? ` Live check: ${k.liveNote}.` : ""), where: k.file ? `${k.file}${k.line ? ":" + k.line : ""}` : "" });
  }
  for (const c of quick?.checks || []) if (c.area !== "keys" || !keys) add({ area: c.area, status: c.status, title: c.name, detail: c.detail, where: c.where || "", fix: c.fix || "" });
  const SEV = { critical: "fail", important: "fail", minor: "warn", "accepted-risk": "warn" };
  for (const f of findings) {
    if (f.status === "withdrawn") continue;
    const status = f.status === "fixed" ? "fixed" : f.status === "accepted" ? "warn" : f.status === "candidate" ? "warn" : SEV[f.severity] || "warn";
    const note = { candidate: "Suspected, not yet reproduced.", open: "", fixed: "Fixed, with before and after proof.", accepted: `Accepted risk${f.reason ? ": " + f.reason : "."}`, manual: `Needs you${f.reason ? ": " + f.reason : "."} See MANUAL.md.` }[f.status] || "";
    add({ area: AREAS.includes(f.surface) ? f.surface : "platform", status, id: f.id, sev: f.severity, title: f.title, detail: [f.scenario, note].filter(Boolean).join(" "), where: f.location, fix: f.status === "fixed" ? "" : f.fix || "" });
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
  for (const [ph, why] of Object.entries(state.skipped || {})) add({ area: ph === "grow" ? "seo" : ph === "test" ? "flows" : "platform", status: "skip", title: `The ${ph} phase was skipped`, detail: why });
  for (const name of readJson(P("target.json"))?.withheld || []) add({ area: "keys", status: "skip", title: `${name} was not used`, detail: "Unsafe to test with, so the app was run without it. Checks that need it were not run." });
  const verdictLine = /Verdict:\**\s*\**(SHIP|FIX THEN SHIP|HOLD)/.exec(readText(P("READINESS.md")));
  const n = (s) => rows.filter((r) => r.status === s).length;
  const counts = { fail: n("fail"), warn: n("warn"), pass: n("pass"), fixed: n("fixed"), skip: n("skip") };
  const full = state.done.includes("audit");
  const verdict = verdictLine ? verdictLine[1] : counts.fail ? (full ? "HOLD" : "PROBLEMS FOUND") : rows.length === 0 ? "NOTHING CHECKED YET" : full ? "NO BLOCKERS FOUND" : "NO BLOCKERS IN WHAT WAS CHECKED";
  const covered = new Set(rows.filter((r) => r.status !== "skip").map((r) => r.area));
  const notChecked = AREAS.filter((a) => !covered.has(a) && !(a === "payments" && stack && !stack.payments?.length));
  return { app: stack?.name || uc?.app || "", stack, state, rows, counts, verdict, final: Boolean(verdictLine), notChecked, phases: PHASES.map((p) => ({ id: p, done: state.done.includes(p), current: state.phase === p })), generatedAt: new Date().toISOString() };
}

/** The prompt a person pastes into their coding agent to get the listed problems fixed. */
export function fixPrompt(d, only) {
  const items = (only ? [only] : d.rows.filter((r) => r.status === "fail"));
  if (!items.length) return "";
  const lines = items.map((r, i) => `${i + 1}. ${r.id ? r.id + " " : ""}${r.title}${r.where ? `\n   Where: ${r.where}` : ""}${r.detail ? `\n   What happens: ${r.detail}` : ""}${r.fix ? `\n   Suggested fix: ${r.fix}` : ""}`);
  return [
    `Fix ${items.length === 1 ? "this problem" : `these ${items.length} problems`} that prodproof found in this app${d.app ? ` (${d.app})` : ""}.`,
    "",
    ...lines,
    "",
    "How to work:",
    "- Work on a branch, never on the default branch. Use a local or preview copy and test keys only.",
    "- One problem at a time, most serious first. Reproduce it first, then write a failing test, then fix the cause, then show the test passing.",
    "- Do not weaken a test to make it pass. Do not print secret values. If a key leaked, remove it from the code and tell me to rotate it.",
    "- If github.com/Uwais12/prodproof is available, follow its RUN.md and fix skill, and re-run its report when you are done.",
    "- When everything is fixed, show me a summary and ask before pushing or deploying anything.",
  ].join("\n");
}

/** Plain-text summary for the terminal. */
export function summary(d, path) {
  const c = d.counts, list = (st) => d.rows.filter((r) => r.status === st);
  const block = (title, rows, max = 12) => rows.length ? ["", title, ...rows.slice(0, max).map((r, i) => `  ${String(i + 1).padStart(2)}. ${r.id ? r.id + " " : ""}${r.title}${r.where ? `  (${r.where})` : ""}`), ...(rows.length > max ? [`      …and ${rows.length - max} more in the report`] : [])] : [];
  return [
    `prodproof${d.app ? " · " + d.app : ""} · ${d.verdict}`,
    `  ${c.fail} problem${c.fail === 1 ? "" : "s"} · ${c.warn} to check · ${c.fixed} fixed · ${c.pass} passed`,
    ...block("Problems", list("fail")), ...block("To check", list("warn"), 6), ...block("Fixed, with proof", list("fixed"), 6),
    ...(d.notChecked.length ? ["", `Not checked yet: ${d.notChecked.map((a) => AREA_NAME[a]).join(", ")}`] : []),
    "", `Full report: ${path}`,
    ...(c.fail ? ["", 'Next: ask the person "Do you want me to apply the suggested fixes?"'] : d.final && d.verdict === "SHIP" ? ["", 'Next: ask the person "Ready to ship? I can open the pull request, and merge it to production if you say so."'] : []),
  ].join("\n");
}

export function render(d) {
  const WORD = { fail: "Problem", warn: "To check", pass: "Passed", fixed: "Fixed", skip: "Not checked" };
  const order = { fail: 0, warn: 1, fixed: 2, pass: 3, skip: 4 };
  const c = d.counts, good = /^(SHIP|NO BLOCKERS)/.test(d.verdict), bad = /HOLD|PROBLEMS/.test(d.verdict);
  const headline = c.fail ? `${c.fail} problem${c.fail > 1 ? "s" : ""} to fix before you ship.` : !d.rows.length ? "Nothing checked yet." : d.final && d.verdict === "SHIP" ? "Ready to ship." : c.warn ? "No blockers. A few things to check." : "Nothing blocking in what was checked.";
  const ICON = { fail: '<path d="M8 8l8 8M16 8l-8 8"/>', warn: '<path d="M12 7v6M12 16.5v.5"/>', pass: '<path d="M7.5 12.5l3 3 6-6.5"/>', fixed: '<path d="M7.5 12.5l3 3 6-6.5"/>', skip: '<path d="M8 12h8"/>' };
  const icon = (s) => `<svg class="ic ${s}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12"/><g fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${ICON[s]}</g></svg>`;
  let n = 0;
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const item = (r) => {
    const i = n++, open = r.status === "fail";
    const body = `${r.detail ? `<p>${esc(r.detail)}</p>` : ""}${r.fix ? `<p class="fix"><b>Suggested fix</b>${esc(r.fix)}</p>` : ""}${r.where ? `<p class="where"><code>${esc(r.where)}</code></p>` : ""}${r.status === "fail" ? `<button class="link" data-copy="${esc(fixPrompt(d, r))}">Copy prompt for this fix</button>` : ""}`;
    return `<details class="item ${r.status}" data-s="${r.status}"${open ? " open" : ""}><summary>${icon(r.status)}<span class="t">${esc(cap(r.title))}</span>${r.sev && r.status === "fail" ? `<span class="sev">${esc(r.sev)}</span>` : ""}${r.id ? `<span class="id">${esc(r.id)}</span>` : ""}<span class="st">${WORD[r.status]}</span><svg class="chev" viewBox="0 0 12 12"><path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></summary>${body ? `<div class="body">${body}</div>` : ""}</details>`;
  };
  const section = (a) => {
    const rs = d.rows.filter((r) => r.area === a).sort((x, y) => order[x.status] - order[y.status]);
    return rs.length ? `<section class="area" id="${a}"><h2>${esc(AREA_NAME[a])}</h2><div class="group">${rs.map(item).join("")}</div></section>` : "";
  };
  const stackLine = d.stack ? [d.stack.framework, ...(d.stack.db || []), ...(d.stack.auth || []), ...(d.stack.payments || []), d.stack.host].filter(Boolean).join(" · ") : "";
  const tab = (k, label, num) => `<button class="tab" data-f="${k}" ${num === 0 && k !== "all" ? "disabled" : ""}><b>${num}</b><span>${label}</span></button>`;
  const all = d.rows.length, prompt = fixPrompt(d);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>prodproof report${d.app ? " · " + esc(d.app) : ""}</title>
<style>
:root{color-scheme:light dark;--bg:light-dark(#f5f5f7,#000);--card:light-dark(#fff,#1c1c1e);--ink:light-dark(#1d1d1f,#f5f5f7);--muted:light-dark(#6e6e73,#98989d);--hair:light-dark(rgba(0,0,0,.08),rgba(255,255,255,.12));--fill:light-dark(rgba(0,0,0,.05),rgba(255,255,255,.1));--red:light-dark(#d70015,#ff453a);--green:light-dark(#248a3d,#30d158);--amber:light-dark(#b25000,#ff9f0a);--grey:light-dark(#8e8e93,#636366)}
*{box-sizing:border-box;min-width:0}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.47 -apple-system,BlinkMacSystemFont,"SF Pro Text","Helvetica Neue","Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased;overflow-x:clip}
.wrap{max-width:860px;margin:0 auto;padding:clamp(28px,6vw,72px) max(5vw,20px) 80px}
.brand{display:flex;gap:9px;align-items:center;font-weight:600;font-size:17px;letter-spacing:-.01em}.brand svg{width:22px;height:22px}
.verdict{margin-top:clamp(36px,7vw,72px);font-size:14px;font-weight:600;letter-spacing:.02em;display:flex;align-items:center;gap:8px}.verdict i{width:9px;height:9px;border-radius:50%;background:currentColor}
.verdict.good{color:var(--green)}.verdict.bad{color:var(--red)}.verdict.mid{color:var(--amber)}
h1{font:600 clamp(36px,6.4vw,60px)/1.05 -apple-system,BlinkMacSystemFont,"SF Pro Display","Helvetica Neue",sans-serif;letter-spacing:-.025em;margin:10px 0 14px;text-wrap:balance}
.meta{color:var(--muted);font-size:15px}
.tabs{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px;margin:clamp(28px,5vw,44px) 0 0}
.tab{appearance:none;border:0;background:var(--card);color:inherit;border-radius:16px;padding:14px 16px;text-align:left;font:inherit;cursor:pointer;min-height:44px;transition:box-shadow .15s}
.tab b{display:block;font:600 30px/1.1 -apple-system,"SF Pro Display",sans-serif;letter-spacing:-.02em}.tab span{font-size:13px;color:var(--muted)}
.tab[data-f=fail] b{color:var(--red)}.tab[data-f=warn] b{color:var(--amber)}.tab[data-f=fixed] b,.tab[data-f=pass] b{color:var(--green)}
.tab[aria-pressed=true]{box-shadow:0 0 0 2px var(--ink)}.tab:focus-visible{outline:2px solid var(--ink);outline-offset:2px}.tab:disabled{opacity:.45;cursor:default}.tab:disabled b{color:var(--muted)}
.act{display:flex;gap:14px 18px;align-items:center;flex-wrap:wrap;margin-top:18px;background:var(--card);border-radius:16px;padding:16px 18px}
.act p{margin:0;flex:1 1 16em;font-size:15px;color:var(--muted)}.act p b{color:var(--ink);font-weight:600;display:block;font-size:17px}
.btn{appearance:none;border:0;border-radius:980px;background:var(--ink);color:var(--bg);font:600 15px/1 inherit;font-family:inherit;padding:0 20px;min-height:44px;cursor:pointer;white-space:nowrap}.btn:focus-visible{outline:2px solid var(--ink);outline-offset:3px}
.area{margin-top:34px}.area h2{font-size:13px;font-weight:600;color:var(--muted);letter-spacing:.02em;text-transform:uppercase;margin:0 0 8px 16px}
.group{background:var(--card);border-radius:16px;overflow:hidden}
.item+.item{border-top:1px solid var(--hair)}.item[hidden]{display:none}
summary{list-style:none;display:grid;grid-template-columns:24px minmax(0,1fr) auto auto auto 12px;gap:12px;align-items:center;padding:13px 16px;cursor:pointer;min-height:50px}
summary::-webkit-details-marker{display:none}summary:focus-visible{outline:2px solid var(--ink);outline-offset:-2px;border-radius:16px}
.ic{width:24px;height:24px}.ic circle{stroke:none}.ic g{stroke:#fff}.ic.fail circle{fill:var(--red)}.ic.warn circle{fill:var(--amber)}.ic.pass circle,.ic.fixed circle{fill:var(--green)}.ic.skip circle{fill:var(--grey)}
.t{font-weight:600;letter-spacing:-.01em;overflow-wrap:anywhere}.item.pass .t,.item.skip .t{font-weight:400}
.sev{font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--red);white-space:nowrap}
.id{font:12.5px ui-monospace,"SF Mono",Menlo,monospace;color:var(--muted);white-space:nowrap}.st{font-size:14px;color:var(--muted);white-space:nowrap}.item.fail .st{color:var(--red)}.item.fixed .st{color:var(--green)}
.chev{width:12px;height:12px;color:var(--grey);transition:transform .15s}details[open]>summary .chev{transform:rotate(90deg)}
.body{padding:0 16px 16px 52px;display:grid;gap:10px}.body p{margin:0;color:var(--muted);font-size:15px}
.fix{background:var(--fill);border-radius:12px;padding:12px 14px;color:var(--ink)!important}.fix b{display:block;font-size:12px;letter-spacing:.03em;text-transform:uppercase;color:var(--muted);margin-bottom:3px}
code{font:13px ui-monospace,"SF Mono",Menlo,monospace;overflow-wrap:anywhere}
.link{appearance:none;border:0;background:none;color:light-dark(#0066cc,#2997ff);font:inherit;font-size:15px;padding:6px 0;cursor:pointer;justify-self:start;min-height:32px}
.note{margin-top:34px;background:var(--card);border-radius:16px;padding:16px 18px;font-size:15px;color:var(--muted)}.note b{color:var(--ink);font-weight:600}
.empty{margin-top:34px;text-align:center;color:var(--muted);display:none}
footer{color:var(--muted);font-size:13px;margin-top:40px;text-align:center}
@media(max-width:640px){.tabs{grid-template-columns:repeat(2,minmax(0,1fr))}.tab[data-f=all]{grid-column:1/-1}summary{grid-template-columns:24px minmax(0,1fr) 12px}.sev,.id,.st{display:none}.body{padding-left:16px}}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
</style></head><body><div class="wrap">
<div class="brand"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="#12b76a"/><path d="M19 33 28 42 45 23" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>prodproof</div>
<div class="verdict ${good ? "good" : bad ? "bad" : "mid"}"><i></i>${esc(d.verdict)}</div>
<h1>${esc(headline)}</h1>
<div class="meta">${[d.app, stackLine, d.final ? "Full audit" : d.state.done.length ? "Audit in progress" : "Quick check", d.generatedAt.slice(0, 16).replace("T", " ") + " UTC"].filter(Boolean).map(esc).join(" · ")}</div>
<div class="tabs" role="group" aria-label="Show">${tab("fail", "Problems", c.fail)}${tab("warn", "To check", c.warn)}${tab("fixed", "Fixed", c.fixed)}${tab("pass", "Passed", c.pass)}${tab("all", "Everything", all)}</div>
${prompt ? `<div class="act"><p><b>Hand these to your coding agent.</b>One prompt with every problem, where it is and how to fix it.</p><button class="btn" data-copy="${esc(prompt)}">Copy fix prompt</button></div>` : ""}
<main>${AREAS.map(section).join("")}
<p class="empty" id="empty">Nothing in this view.</p>
${d.notChecked.length ? `<div class="note"><b>Not checked yet.</b> ${d.notChecked.map((a) => esc(AREA_NAME[a])).join(", ")}. ${d.final ? "" : "The quick check covers what can be read without running your app. The full audit covers the rest."}</div>` : ""}
</main>
<footer>Made by prodproof from the files in .prodproof. "Passed" means tried and nothing found, not a guarantee.</footer>
</div>
<script>
{
  const tabs = [...document.querySelectorAll(".tab")], items = [...document.querySelectorAll(".item")], areas = [...document.querySelectorAll(".area")];
  const show = (f) => {
    for (const t of tabs) t.setAttribute("aria-pressed", t.dataset.f === f);
    for (const i of items) i.hidden = f !== "all" && i.dataset.s !== f;
    let any = false;
    for (const a of areas) { const v = a.querySelector(".item:not([hidden])"); a.hidden = !v; any = any || Boolean(v); }
    document.getElementById("empty").style.display = any ? "none" : "block";
  };
  for (const t of tabs) t.addEventListener("click", () => show(t.dataset.f));
  show(${c.fail ? '"fail"' : '"all"'});
  for (const b of document.querySelectorAll("[data-copy]")) b.addEventListener("click", async () => {
    const text = b.dataset.copy, old = b.textContent;
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch {
      const ta = document.createElement("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand("copy"); } catch {} ta.remove();
    }
    b.textContent = ok ? "Copied" : "Could not copy"; setTimeout(() => (b.textContent = old), 1600);
  });
}
</script></body></html>`;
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
  const args = parseArgs(process.argv.slice(2), { bool: ["open", "prompt"] });
  help(args, `
Usage: report.mjs [--dir <app>] [--open] [--prompt] [--json]
Writes .prodproof/report.html from everything prodproof has recorded so far (what passed, what failed, what was fixed,
what is still to check) and prints a summary. --open shows the page in your browser.
--prompt prints only the copy-and-paste prompt that asks a coding agent to fix the listed problems.
`);
  const data = collect(args.dir), out = statePath(args.dir, "report.html");
  ensureIgnore(args.dir);
  writeFileSync(out, render(data));
  if (args.prompt && !args.json) { process.stdout.write((fixPrompt(data) || "No problems to fix.") + "\n"); }
  else {
    const opened = args.open ? openFile(out) : false;
    finish(args, { path: out, verdict: data.verdict, counts: data.counts, notChecked: data.notChecked, opened, fixPrompt: fixPrompt(data) }, summary(data, out) + (opened ? "\n(opened in your browser)" : ""));
  }
}
