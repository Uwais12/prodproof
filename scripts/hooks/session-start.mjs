#!/usr/bin/env node
// SessionStart: if this project has a prodproof run, put where it stands back into context.
import { readFileSync } from "node:fs";
import { loadState, check, loadFindings, PHASES } from "../contract.mjs";

let input = {};
try { input = JSON.parse(readFileSync(0, "utf8")); } catch {}
const dir = input.cwd || process.cwd();
let state;
try { state = loadState(dir); } catch { process.exit(0); }
if (!state.startedAt) process.exit(0);
const findings = loadFindings(dir).filter((f) => !f.__bad);
const open = findings.filter((f) => f.status === "open"), cand = findings.filter((f) => f.status === "candidate");
const next = state.phase || PHASES.find((p) => !state.done.includes(p));
const missing = state.phase ? check(dir, state.phase) : [];
const lines = [
  "prodproof run in progress in this project (.prodproof/).",
  `Finished phases: ${state.done.join(", ") || "none"}. ${state.phase ? `Current phase: ${state.phase}.` : next ? `Next phase: ${next}.` : "All phases finished."}`,
  state.paused ? `Paused, waiting on the person: ${state.paused}` : "",
  missing.length ? `Current phase still needs:\n${missing.slice(0, 12).map((m) => `  - ${m}`).join("\n")}${missing.length > 12 ? `\n  …and ${missing.length - 12} more (contract.mjs check)` : ""}` : "",
  open.length ? `Open findings: ${open.map((f) => `${f.id} (${f.severity}) ${f.title}`).join("; ")}` : "",
  cand.length ? `Unverified candidates: ${cand.map((f) => f.id).join(", ")}` : "",
  "Rules: local or preview only, never production; no secret values in output; evidence before claims.",
].filter(Boolean);
process.stdout.write(lines.join("\n") + "\n");
