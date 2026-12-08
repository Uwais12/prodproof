import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync, spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const script = (n) => join(ROOT, "scripts", n);

/** Temp app dir from a { "path": "content" } map. */
export function app(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), "prodproof-test-"));
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), typeof c === "string" ? c : JSON.stringify(c, null, 2));
  }
  return dir;
}
export function put(dir, p, c) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), typeof c === "string" ? c : JSON.stringify(c)); }
export function gitInit(dir, branch = "main") {
  const g = (...a) => execFileSync("git", a, { cwd: dir, stdio: "ignore" });
  g("init", "-q", "-b", branch); g("config", "user.email", "t@example.com"); g("config", "user.name", "t");
  g("add", "-A"); g("commit", "-q", "--allow-empty", "-m", "init");
  return g;
}
export function run(name, args = [], opts = {}) {
  const r = spawnSync("node", [script(name), ...args], { encoding: "utf8", input: opts.input, cwd: opts.cwd });
  let json = null; try { json = JSON.parse(r.stdout); } catch {}
  return { code: r.status, out: r.stdout, err: r.stderr, json };
}
/** Local HTTP server; handler(req, body) → { status, headers, body }. */
export async function server(handler) {
  const srv = createServer((req, res) => {
    let body = ""; req.on("data", (c) => (body += c));
    req.on("end", () => { const r = handler(req, body) || {}; res.writeHead(r.status ?? 200, r.headers || { "content-type": "application/json" }); res.end(typeof r.body === "string" ? r.body : JSON.stringify(r.body ?? {})); });
  });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  return { url: `http://127.0.0.1:${srv.address().port}`, close: () => new Promise((ok) => srv.close(ok)) };
}
export const jwt = (payload) => `${Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url")}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.fake-signature`;
/** Async run: needed when the script talks to a server living in this test process. */
export function runAsync(name, args = []) {
  return new Promise((ok) => {
    const c = spawn("node", [script(name), ...args]); let out = "", err = "";
    c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (err += d));
    c.on("close", (code) => { let json = null; try { json = JSON.parse(out); } catch {} ok({ code, out, err, json }); });
  });
}
