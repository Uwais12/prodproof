// Shared helpers. Zero dependencies, Node >= 20.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";

export const NAME = "prodproof";
export const STATE_DIR = `.${NAME}`;

/** parseArgs(["--dir","x","--json","a"], { bool:["json"], multi:["env"] }) → { dir:"x", json:true, _:["a"] } */
export function parseArgs(argv, spec = {}) {
  const bool = new Set([...(spec.bool || []), "json", "help"]);
  const multi = new Set(spec.multi || []);
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { out._.push(a); continue; }
    const eq = a.indexOf("=");
    const key = (eq > 0 ? a.slice(2, eq) : a.slice(2)).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    if (bool.has(key)) { out[key] = true; continue; }
    // A flag with no value after it (end of line, or another flag next) is a switch.
    if (eq < 0 && (argv[i + 1] === undefined || argv[i + 1].startsWith("--"))) { out[key] = true; continue; }
    const val = eq > 0 ? a.slice(eq + 1) : argv[++i];
    if (multi.has(key)) (out[key] ||= []).push(val); else out[key] = val;
  }
  out.dir = resolve(out.dir || process.cwd());
  return out;
}

export function fail(msg, code = 1) { process.stderr.write(msg + "\n"); process.exit(code); }
export function help(args, text) { if (args.help) { process.stdout.write(text.trim() + "\n"); process.exit(0); } }

/** Print a result as JSON or as text, then exit with the given code. */
export function finish(args, result, text, code = 0) {
  process.stdout.write((args.json ? JSON.stringify(result, null, 2) : text.trimEnd()) + "\n");
  process.exitCode = code;
}

export const stateDir = (dir) => join(dir, STATE_DIR);
export const statePath = (dir, ...p) => join(dir, STATE_DIR, ...p);
export function readJson(path, fallback = null) {
  try { return JSON.parse(readFileSync(path, "utf8")); } catch { return fallback; }
}
export function writeJson(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
}
export function readText(path, fallback = "") { try { return readFileSync(path, "utf8"); } catch { return fallback; } }
export const exists = (p) => existsSync(p);

export function git(dir, ...args) {
  try { return execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return null; }
}
export function defaultBranch(dir) {
  const head = git(dir, "symbolic-ref", "--short", "refs/remotes/origin/HEAD");
  if (head) return head.replace(/^origin\//, "");
  for (const b of ["main", "master"]) if (git(dir, "rev-parse", "--verify", "--quiet", `refs/heads/${b}`) !== null) return b;
  return "main";
}

/** Parse a dotenv file into [{ key, value, line }]. Handles quotes, `export`, comments. */
export function parseEnv(text) {
  const out = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const m = raw.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) return;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"') && v.length > 1) || (v.startsWith("'") && v.endsWith("'") && v.length > 1)) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, "");
    out.push({ key: m[1], value: v, line: i + 1 });
  });
  return out;
}
export function envFiles(dir) {
  let names = [];
  try { names = readdirSync(dir); } catch { return []; }
  return names.filter((n) => /^\.env(\..+)?$/.test(n) && !/\.(example|sample|template|dist)$/.test(n) && statSync(join(dir, n)).isFile()).sort();
}

/** Describe a secret without revealing it: keeps a known public prefix only. */
export function shape(value) {
  const m = value.match(/^(sk_live_|sk_test_|rk_live_|rk_test_|pk_live_|pk_test_|whsec_|sb_secret_|sb_publishable_|sk-ant-|sk-proj-|sk-|re_|ghp_|AKIA|eyJ|mongodb\+srv:\/\/|mongodb:\/\/)/);
  return `${m ? m[1] + "…" : "…"}(${value.length} chars)`;
}
export function decodeJwtPayload(token) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try { return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")); } catch { return null; }
}
export function isLocalHost(hostname) {
  const h = hostname.replace(/^\[|\]$/g, "");
  return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "0.0.0.0" || h === "host.docker.internal" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".test");
}
export function requireLocal(url, allowRemote) {
  let u;
  try { u = new URL(url); } catch { fail(`Not a URL: ${url}`, 2); }
  if (!isLocalHost(u.hostname) && !allowRemote) fail(`Refusing to probe ${u.hostname}: only local targets are probed by default. Pass --allow-remote for a preview deployment you own; never a production URL.`, 2);
  return u;
}
export async function http(url, opts = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), opts.timeout ?? 8000);
  try {
    const res = await fetch(url, { redirect: "manual", ...opts, signal: ctl.signal });
    const body = await res.text();
    let json = null; try { json = JSON.parse(body); } catch {}
    return { ok: res.ok, status: res.status, headers: res.headers, body, json };
  } catch (e) {
    return { ok: false, status: 0, headers: new Headers(), body: "", json: null, error: e.name === "AbortError" ? "timeout" : (e.cause?.code || e.message) };
  } finally { clearTimeout(timer); }
}
export function walk(dir, visit, depth = 0) {
  if (depth > 12) return;
  let names; try { names = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const d of names) {
    if (d.name === "node_modules" || d.name === ".git") continue;
    const p = join(dir, d.name);
    if (d.isDirectory()) walk(p, visit, depth + 1); else if (d.isFile()) visit(p);
  }
}
