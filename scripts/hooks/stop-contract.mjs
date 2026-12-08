#!/usr/bin/env node
// Stop: while a phase is active and its contract is unmet, send the session back to finish it (once per stop).
import { readFileSync } from "node:fs";
import { loadState, check } from "../contract.mjs";

let input = {};
try { input = JSON.parse(readFileSync(0, "utf8")); } catch { process.exit(0); }
if (input.stop_hook_active) process.exit(0);
const dir = input.cwd || process.cwd();
let state;
try { state = loadState(dir); } catch { process.exit(0); }
if (!state.phase || state.paused) process.exit(0);
const missing = check(dir, state.phase);
if (missing.length === 0) process.exit(0);
const reason = [
  `The prodproof "${state.phase}" phase is not finished. Still needed:`,
  ...missing.slice(0, 15).map((m) => `- ${m}`),
  missing.length > 15 ? `- …and ${missing.length - 15} more (run contract.mjs check ${state.phase})` : "",
  "",
  "Finish these, then run contract.mjs done " + state.phase + ".",
  'If you are waiting on the person for an answer or a decision, or something outside your control blocks you, run: contract.mjs pause "<what you need>" and then stop.',
].filter((l) => l !== "").join("\n");
process.stdout.write(JSON.stringify({ decision: "block", reason }) + "\n");
