#!/usr/bin/env node
// Findings ledger: .prodproof/findings.jsonl. Enforces the evidence rules.
import { join } from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";
import { parseArgs, help, finish, fail, readText, exists, statePath } from "./lib/util.mjs";
import { validateFinding, TRANSITIONS, STATUSES } from "./lib/validate.mjs";

const args = parseArgs(process.argv.slice(2), { multi: ["evidence"] });
help(args, `
Usage: findings.mjs <command> [--dir <app>] [--json]
  add --surface <s> --severity <s> --title "…" --location "file:line" --scenario "…" [--fix "…"]
      [--use-case D2] [--class rls-permissive-policy] [--evidence <path>]...     adds a candidate
  add --from '<json>'                                                           same, from a JSON object
  set <id> --status <${STATUSES.join("|")}> [--reason "…"] [--evidence <path>]...
  list [--status open]
  summary
Rules: candidate → open needs an evidence file that exists; → fixed needs evidence/<id>/red.txt and green.txt;
accepted / manual / withdrawn need --reason.
`);
const dir = args.dir, file = statePath(dir, "findings.jsonl");
const load = () => readText(file).split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
const save = (list) => { mkdirSync(statePath(dir), { recursive: true }); writeFileSync(file, list.map((f) => JSON.stringify(f)).join("\n") + (list.length ? "\n" : "")); };
const [cmd, id] = args._;
const list = load();

if (cmd === "add") {
  let f = {};
  if (args.from) { try { f = JSON.parse(args.from); } catch { fail("--from is not valid JSON", 2); } }
  f = { id: f.id, surface: args.surface ?? f.surface, severity: args.severity ?? f.severity, title: args.title ?? f.title,
    location: args.location ?? f.location, scenario: args.scenario ?? f.scenario, evidence: args.evidence ?? f.evidence ?? [],
    fix: args.fix ?? f.fix, status: "candidate", useCase: args.useCase ?? f.useCase, class: args.class ?? f.class };
  if (!f.id) f.id = `F-${String(list.reduce((n, x) => Math.max(n, Number(x.id?.slice(2)) || 0), 0) + 1).padStart(3, "0")}`;
  if (list.some((x) => x.id === f.id)) fail(`${f.id} already exists`, 1);
  for (const k of Object.keys(f)) if (f[k] === undefined) delete f[k];
  const errs = validateFinding(f);
  if (errs.length) fail(`Not added:\n${errs.map((e) => `  - ${e}`).join("\n")}`, 1);
  list.push(f); save(list);
  finish(args, f, `${f.id} added as a candidate (${f.severity}, ${f.surface}). It becomes a finding once the verifier reproduces it.`);
} else if (cmd === "set") {
  const f = list.find((x) => x.id === id);
  if (!f) fail(`No finding ${id ?? ""}`, 1);
  const to = args.status;
  if (!STATUSES.includes(to)) fail(`--status must be one of ${STATUSES.join(", ")}`, 2);
  if (!TRANSITIONS[f.status].includes(to)) fail(`${f.id} is ${f.status}: it can only become ${TRANSITIONS[f.status].join(" or ")}`, 1);
  if (args.evidence) f.evidence = [...new Set([...(f.evidence || []), ...args.evidence])];
  if (to === "open" && !(f.evidence || []).some((e) => exists(join(dir, e)))) fail(`${f.id} cannot be open without evidence: save the reproduction under .prodproof/evidence/${f.id}/ and pass --evidence <path>`, 1);
  if (to === "fixed") for (const n of ["red.txt", "green.txt"]) if (!exists(statePath(dir, "evidence", f.id, n))) fail(`${f.id} cannot be fixed without .prodproof/evidence/${f.id}/${n} (the failing run before the fix and the passing run after)`, 1);
  if (["accepted", "manual", "withdrawn"].includes(to) && !args.reason) fail(`--reason is required to mark a finding ${to}`, 2);
  f.status = to; if (args.reason) f.reason = args.reason;
  save(list);
  finish(args, f, `${f.id} is now ${to}.`);
} else if (cmd === "list") {
  const rows = list.filter((f) => !args.status || f.status === args.status);
  finish(args, rows, rows.length ? rows.map((f) => `${f.id}  ${f.status.padEnd(9)} ${f.severity.padEnd(13)} ${f.surface.padEnd(11)} ${f.title}\n       ${f.location}`).join("\n") : "No findings.");
} else if (cmd === "summary" || !cmd) {
  const by = (k) => list.reduce((o, f) => ((o[f[k]] = (o[f[k]] || 0) + 1), o), {});
  const s = { total: list.length, byStatus: by("status"), bySeverity: by("severity"), openBlocking: list.filter((f) => f.status === "open" && f.severity !== "minor" && f.severity !== "accepted-risk").map((f) => f.id) };
  finish(args, s, `${s.total} findings · ${Object.entries(s.byStatus).map(([k, v]) => `${v} ${k}`).join(" · ") || "none"}${s.openBlocking.length ? `\nBlocking: ${s.openBlocking.join(", ")}` : ""}`);
} else fail(`Unknown command "${cmd}". Try --help`, 2);
