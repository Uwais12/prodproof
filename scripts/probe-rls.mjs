#!/usr/bin/env node
// Supabase row-level-security probe: tries to read (and optionally insert into) every table the way a stranger would.
import { join } from "node:path";
import { readdirSync } from "node:fs";
import { parseArgs, help, finish, fail, readText, envFiles, parseEnv, requireLocal, http } from "./lib/util.mjs";

const args = parseArgs(process.argv.slice(2), { bool: ["allowRemote", "writeProbes"] });
help(args, `
Usage: probe-rls.mjs [--dir <app>] [--url <supabase url>] [--anon <anon key>] [--tables a,b,c]
                     [--jwt-b <user B access token> --owner-col user_id --a-id <user A id>]
                     [--write-probes] [--allow-remote] [--json]
For each table: reads it with only the public anon key. Rows coming back means anyone on the internet can read them.
With --jwt-b: also reads user A's rows while signed in as user B (cross-user leak).
--write-probes also tries an empty insert as anon (a created row is deleted again).
URL and key default to NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY from the env files; tables default to
those created in supabase/migrations. Local URLs only, unless --allow-remote (a test project you own, never production).
An empty table proves nothing: seed a row owned by another user first.
`);

export function tablesFromMigrations(dir) {
  const out = new Set();
  let files = []; try { files = readdirSync(join(dir, "supabase/migrations")).filter((f) => f.endsWith(".sql")).sort(); } catch {}
  for (const f of files) {
    const sql = readText(join(dir, "supabase/migrations", f)).replace(/--.*$/gm, "");
    for (const m of sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?public"?\.)?"?([a-z_][a-z0-9_]*)"?/gi)) out.add(m[1]);
    for (const m of sql.matchAll(/drop\s+table\s+(?:if\s+exists\s+)?(?:"?public"?\.)?"?([a-z_][a-z0-9_]*)"?/gi)) out.delete(m[1]);
  }
  return [...out];
}

export async function probe({ url, anon, tables, jwtB, ownerCol, aId, writeProbes }) {
  const base = url.replace(/\/$/, "") + "/rest/v1/";
  const h = (token) => ({ apikey: anon, Authorization: `Bearer ${token}`, "Content-Type": "application/json" });
  const results = [];
  for (const t of tables) {
    const r = { table: t, checks: [] };
    const add = (check, level, detail) => r.checks.push({ check, level, detail });
    const sel = await http(`${base}${t}?select=*&limit=3`, { headers: h(anon) });
    if (sel.status === 0) add("anon select", "error", `could not reach Supabase (${sel.error})`);
    else if (sel.ok && Array.isArray(sel.json) && sel.json.length > 0) add("anon select", "critical", `anyone can read this table without signing in (${sel.json.length}+ rows returned; columns: ${Object.keys(sel.json[0]).join(", ")})`);
    else if (sel.ok) add("anon select", "inconclusive", "0 rows: RLS may be blocking, or the table is empty. Seed a row and re-run.");
    else if (sel.status === 404 || sel.json?.code === "PGRST205" || sel.json?.code === "42P01") add("anon select", "ok", "table is not exposed through the API");
    else add("anon select", "ok", `blocked (HTTP ${sel.status}${sel.json?.code ? " " + sel.json.code : ""})`);

    if (jwtB && ownerCol && aId) {
      const x = await http(`${base}${t}?select=*&${encodeURIComponent(ownerCol)}=eq.${encodeURIComponent(aId)}&limit=3`, { headers: h(jwtB) });
      if (x.ok && Array.isArray(x.json) && x.json.length > 0) add("user B reads user A", "critical", `signed in as B, ${x.json.length}+ of A's rows came back`);
      else if (x.ok) add("user B reads user A", "ok", "0 of A's rows visible to B (make sure A has rows)");
      else if (x.status === 400) add("user B reads user A", "skipped", `no "${ownerCol}" column on this table`);
      else add("user B reads user A", "ok", `blocked (HTTP ${x.status})`);
    }
    if (writeProbes) {
      const ins = await http(`${base}${t}`, { method: "POST", headers: { ...h(anon), Prefer: "return=representation" }, body: "{}" });
      if (ins.status === 201) {
        add("anon insert", "critical", "anyone can insert rows without signing in");
        const row = Array.isArray(ins.json) ? ins.json[0] : null;
        if (row && row.id !== undefined) {
          const del = await http(`${base}${t}?id=eq.${encodeURIComponent(row.id)}`, { method: "DELETE", headers: h(anon) });
          add("cleanup", del.ok ? "ok" : "important", del.ok ? "probe row deleted (so anon can delete too)" : `probe row id=${row.id} could NOT be deleted as anon: remove it by hand`);
        } else add("cleanup", "important", "a probe row was inserted and has no id column: remove the empty row by hand");
      } else if (ins.json?.code === "23502" || ins.json?.code === "23503" || ins.json?.code === "23514") add("anon insert", "important", `insert got past RLS and failed on a constraint (${ins.json.code}): a well-formed insert would likely succeed`);
      else add("anon insert", "ok", `blocked (HTTP ${ins.status}${ins.json?.code ? " " + ins.json.code : ""})`);
    }
    results.push(r);
  }
  const flat = results.flatMap((r) => r.checks.map((c) => ({ table: r.table, ...c })));
  return { url, tables: results, summary: { critical: flat.filter((c) => c.level === "critical").length, important: flat.filter((c) => c.level === "important").length, inconclusive: flat.filter((c) => c.level === "inconclusive").length, errors: flat.filter((c) => c.level === "error").length } };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const env = Object.fromEntries(envFiles(args.dir).flatMap((f) => parseEnv(readText(join(args.dir, f)))).map((e) => [e.key, e.value]));
  const url = args.url || env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL;
  const anon = args.anon || env.NEXT_PUBLIC_SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY;
  if (!url || !anon) fail("Need a Supabase URL and anon key: pass --url and --anon, or set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in an env file.", 2);
  requireLocal(url, args.allowRemote);
  const tables = args.tables ? args.tables.split(",").map((s) => s.trim()).filter(Boolean) : tablesFromMigrations(args.dir);
  if (tables.length === 0) fail("No tables to probe: pass --tables a,b,c (none found in supabase/migrations).", 2);
  const report = await probe({ url, anon, tables, jwtB: args.jwtB, ownerCol: args.ownerCol, aId: args.aId, writeProbes: args.writeProbes });
  const text = report.tables.map((t) => `${t.table}\n${t.checks.map((c) => `  ${c.level.toUpperCase().padEnd(12)} ${c.check}: ${c.detail}`).join("\n")}`).join("\n") +
    `\n\n${report.summary.critical} critical · ${report.summary.important} important · ${report.summary.inconclusive} inconclusive${report.summary.errors ? ` · ${report.summary.errors} unreachable` : ""}`;
  finish(args, report, text, report.summary.critical || report.summary.important || report.summary.errors ? 1 : 0);
}
