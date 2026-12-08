#!/usr/bin/env node
// Phase state and phase contracts. `check` lists exactly what is still missing.
import { join } from "node:path";
import { statSync } from "node:fs";
import { parseArgs, help, finish, fail, readJson, writeJson, readText, exists, statePath, git, defaultBranch } from "./lib/util.mjs";
import { validateUseCases, validateMachines, validateFinding } from "./lib/validate.mjs";

export const PHASES = ["setup", "map", "test", "audit", "fix", "grow", "report"];

export function loadState(dir) {
  return readJson(statePath(dir, "state.json")) || { version: 1, phase: null, done: [], paused: null, baseSha: null, startedAt: null };
}
const saveState = (dir, s) => writeJson(statePath(dir, "state.json"), s);
export function loadFindings(dir) {
  return readText(statePath(dir, "findings.jsonl")).split("\n").filter((l) => l.trim()).map((l, i) => { try { return JSON.parse(l); } catch { return { __bad: i + 1 }; } });
}
const nonEmpty = (p) => { try { return statSync(p).size > 20; } catch { return false; } };

/** Returns a list of unmet items (empty = contract met). */
export function check(dir, phase) {
  const missing = [];
  const need = (ok, msg) => { if (!ok) missing.push(msg); };
  const P = (...p) => statePath(dir, ...p);
  const findings = loadFindings(dir);
  const useCases = readJson(P("use-cases.json"));
  const results = readJson(P("test-results.json"));

  if (phase === "setup") {
    need(exists(P("stack.json")), "Run detect-stack.mjs --write (.prodproof/stack.json is missing)");
    const target = readJson(P("target.json"));
    need(target && target.baseUrl && target.start, ".prodproof/target.json needs baseUrl and start (how to run the app locally)");
    const keys = readJson(P("keys.json"));
    need(keys, "Run verify-keys.mjs --write (.prodproof/keys.json is missing)");
    // An unsafe key does not stop the run: it must be withheld (never loaded) or, if it leaked, recorded as a finding.
    const withheld = new Set(target?.withheld || []), filed = findings.map((f) => `${f.title} ${f.location} ${f.scenario}`).join(" ");
    for (const k of keys?.items || []) if (k.level === "block" && k.name && !k.name.startsWith("(")) need(withheld.has(k.name) || filed.includes(k.name), `${k.name} is unsafe: add it to "withheld" in target.json (run the app with it blank), or record it with findings.mjs add if it is a leaked secret`);
    const branch = git(dir, "rev-parse", "--abbrev-ref", "HEAD");
    need(branch !== null, "Not a git repository: run git init and commit the app first, so every change can be reviewed and undone");
    if (branch !== null) need(branch !== defaultBranch(dir), `You are on the default branch (${branch}): create a working branch, e.g. git switch -c prodproof/review`);
  }
  if (phase === "map") {
    need(nonEmpty(P("app-map.md")), ".prodproof/app-map.md is missing or empty");
    if (!useCases) need(false, ".prodproof/use-cases.json is missing or not valid JSON");
    else {
      validateUseCases(useCases).forEach((e) => need(false, `use-cases.json: ${e}`));
      const cases = useCases.cases || [];
      need(cases.length >= 5, `use-cases.json has ${cases.length} cases: a real app has at least 5`);
      for (const c of ["auth", "core", "security"]) need(cases.some((x) => x.category === c), `use-cases.json has no "${c}" case`);
    }
    const machines = readJson(P("state-machines.json"));
    if (!machines) need(false, ".prodproof/state-machines.json is missing or not valid JSON");
    else validateMachines(machines).forEach((e) => need(false, `state-machines.json: ${e}`));
  }
  if (phase === "test") {
    if (!useCases) need(false, "use-cases.json is missing: run the map phase first");
    for (const c of useCases?.cases || []) {
      const files = c.tests || [];
      if (files.length === 0) { need(false, `${c.id} "${c.title}" has no test listed in use-cases.json`); continue; }
      for (const f of files) {
        const src = readText(join(dir, f), null);
        if (src === null) need(false, `${c.id}: test file ${f} does not exist`);
        else need(new RegExp(`\\b${c.id}\\b`).test(src), `${c.id}: ${f} does not mention "${c.id}" in a test title`);
      }
    }
    if (!results) need(false, ".prodproof/test-results.json is missing: run the suites and record { command, exitCode, failing }");
    else {
      need(typeof results.exitCode === "number" && typeof results.command === "string", "test-results.json needs command and exitCode");
      const covered = new Set(findings.map((f) => f.useCase).filter(Boolean));
      for (const id of results.failing || []) need(covered.has(id), `${id} is failing with no finding: fix the test, or file the app bug with findings.mjs add --use-case ${id}`);
      need(results.exitCode === 0 || (results.failing || []).length > 0, "Tests exit non-zero but test-results.json lists no failing use case");
    }
  }
  if (phase === "audit" || phase === "fix") {
    findings.forEach((f, i) => {
      if (f.__bad) return need(false, `findings.jsonl line ${f.__bad} is not valid JSON`);
      validateFinding(f).forEach((e) => need(false, `${f.id || `finding ${i + 1}`}: ${e}`));
    });
  }
  if (phase === "audit") {
    const left = findings.filter((f) => f.status === "candidate");
    need(left.length === 0, `${left.length} candidate finding(s) not yet verified (${left.map((f) => f.id).join(", ")}): send each to the verifier, then set open or withdrawn`);
    for (const f of findings.filter((x) => x.status === "open")) {
      const ev = (f.evidence || []).filter((e) => exists(join(dir, e)));
      need(ev.length > 0, `${f.id} is open with no evidence file on disk`);
    }
    const cov = readJson(P("audit-coverage.json"));
    if (!cov || !Array.isArray(cov.surfaces)) need(false, ".prodproof/audit-coverage.json is missing: { surfaces: [{ surface, applicable, tried: [...] }] }");
    else for (const s of ["auth", "database", "payments", "deploy", "platform"]) {
      const e = cov.surfaces.find((x) => x.surface === s);
      need(e && (e.applicable === false || (Array.isArray(e.tried) && e.tried.length > 0)), `audit-coverage.json: surface "${s}" has nothing under "tried" (or mark applicable: false)`);
    }
  }
  if (phase === "fix") {
    for (const f of findings) {
      if (f.status === "open" && (f.severity === "critical" || f.severity === "important")) need(false, `${f.id} (${f.severity}) is still open: fix it, or set it to accepted/manual with a reason`);
      if (f.status === "fixed") for (const n of ["red.txt", "green.txt"]) need(exists(P("evidence", f.id, n)), `${f.id} is marked fixed without .prodproof/evidence/${f.id}/${n}`);
    }
    need(results && results.exitCode === 0, "The full test suite must pass after the fixes: re-run it and update test-results.json");
  }
  if (phase === "grow") {
    for (const f of ["seo-report.md", "market.md"]) {
      need(nonEmpty(P(f)), `.prodproof/${f} is missing`);
      if (nonEmpty(P(f))) need(/https?:\/\//.test(readText(P(f))), `${f} cites no sources: every claim needs a link`);
    }
  }
  if (phase === "report") {
    const r = readText(P("READINESS.md"));
    need(/^\**Verdict:\**\s*\**(SHIP|FIX THEN SHIP|HOLD)\b/m.test(r), ".prodproof/READINESS.md needs a line starting with \"Verdict: SHIP\", \"Verdict: FIX THEN SHIP\" or \"Verdict: HOLD\"");
    need(exists(P("MANUAL.md")), ".prodproof/MANUAL.md is missing (write \"Nothing left to do by hand.\" if that is true)");
    const criticalOpen = findings.some((f) => f.status === "open" && f.severity === "critical");
    if (criticalOpen) need(/Verdict:\**\s*\**HOLD/.test(r), "A critical finding is still open: the verdict must be HOLD");
  }
  return missing;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = parseArgs(process.argv.slice(2));
  help(args, `
Usage: contract.mjs <command> [--dir <app>] [--json]
  status            current phase, finished phases, what the current phase still needs
  begin <phase>     start a phase (${PHASES.join(", ")})
  check [phase]     list what the phase still needs; exit 1 if anything is missing
  done <phase>      mark the phase finished (refused while its contract is unmet)
  skip <phase> "<reason>"  the phase cannot run here: record why and move on (shown as skipped in the report)
  pause "<reason>"  you are waiting on the person: lets the session stop without finishing the phase
  reset             forget phase state (keeps every artifact)
`);
  const [cmd, arg] = args._;
  const dir = args.dir, state = loadState(dir);
  const mustPhase = (p) => { if (!PHASES.includes(p)) fail(`Unknown phase "${p ?? ""}". Phases: ${PHASES.join(", ")}`, 2); return p; };
  if (cmd === "begin") {
    const p = mustPhase(arg);
    Object.assign(state, { phase: p, paused: null, startedAt: state.startedAt || new Date().toISOString(), baseSha: state.baseSha || git(dir, "rev-parse", "HEAD") });
    saveState(dir, state);
    finish(args, state, `Phase "${p}" started. When you think it is finished: contract.mjs check ${p}`);
  } else if (cmd === "check" || cmd === "done") {
    const p = mustPhase(arg || state.phase);
    const missing = check(dir, p);
    if (state.paused) { state.paused = null; saveState(dir, state); }
    if (cmd === "done" && missing.length === 0) {
      state.done = [...new Set([...state.done, p])]; if (state.phase === p) state.phase = null; saveState(dir, state);
      const next = PHASES.find((x) => !state.done.includes(x));
      finish(args, { phase: p, met: true, next: next || null }, `Phase "${p}" done.${next ? ` Next: ${next}` : " All phases finished."}`);
    } else finish(args, { phase: p, met: missing.length === 0, missing },
      missing.length === 0 ? `Phase "${p}": contract met. Run: contract.mjs done ${p}` : `Phase "${p}" is not finished. Still needed:\n${missing.map((m) => `  - ${m}`).join("\n")}`, missing.length === 0 ? 0 : 1);
  } else if (cmd === "skip") {
    const p = mustPhase(arg), why = args._[2];
    if (!why) fail('Say why: contract.mjs skip <phase> "<reason>"', 2);
    state.skipped = { ...(state.skipped || {}), [p]: why }; state.done = [...new Set([...state.done, p])]; if (state.phase === p) state.phase = null; state.paused = null;
    saveState(dir, state);
    const next = PHASES.find((x) => !state.done.includes(x));
    finish(args, { phase: p, skipped: why, next: next || null }, `Phase "${p}" skipped: ${why}.${next ? ` Next: ${next}` : ""}`);
  } else if (cmd === "pause") {
    state.paused = arg || "waiting on the person"; saveState(dir, state);
    finish(args, state, `Paused: ${state.paused}`);
  } else if (cmd === "reset") {
    saveState(dir, { version: 1, phase: null, done: [], paused: null, baseSha: null, startedAt: null });
    finish(args, {}, "Phase state reset. Artifacts kept.");
  } else if (cmd === "status" || !cmd) {
    const missing = state.phase ? check(dir, state.phase) : [];
    const next = PHASES.find((x) => !state.done.includes(x));
    finish(args, { ...state, missing, next: next || null }, [
      `done:    ${state.done.length ? state.done.join(", ") : "nothing yet"}`,
      `current: ${state.phase || "none"}${state.paused ? ` (paused: ${state.paused})` : ""}`,
      `next:    ${state.phase || next || "all phases finished"}`,
      ...(missing.length ? ["", "Current phase still needs:", ...missing.map((m) => `  - ${m}`)] : []),
    ].join("\n"));
  } else fail(`Unknown command "${cmd}". Try --help`, 2);
}
