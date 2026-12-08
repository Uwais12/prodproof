#!/usr/bin/env node
// PreToolUse(Bash): refuses commands that destroy work or touch production. Only active inside a prodproof run.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const stripQuotes = (s) => s.replace(/'[^']*'/g, "''").replace(/"(?:[^"\\]|\\.)*"/g, '""');

/** Returns a reason string when the command must not run, else null. */
export function verdict(command, ctx = {}) {
  const bare = stripQuotes(command);
  const rules = [
    [/\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r|--recursive\s+--force|-r\s+-f|-f\s+-r)[a-zA-Z]*\s+(--\s+)?(\/|~|\$HOME|\.|\.\.|\*|\.git|\.env\S*)(\s|\/?\s*$|\/\*)/, "rm -rf on the project root, home, .git or env files"],
    [/\bgit\s+push\b.*(\s--force\b|\s-f\b|--force-with-lease)/, "force-push"],
    [/\bgit\s+push\b.*\b(origin\s+)?(main|master|production|prod)\b/, "pushing to the default or production branch (Vercel deploys it)"],
    [/\bgit\s+reset\s+--hard\b/, "git reset --hard throws away uncommitted work"],
    [/\bgit\s+clean\s+-[a-zA-Z]*f/, "git clean -f deletes untracked files"],
    [/\bgit\s+checkout\s+(--\s+)?\.(\s|$)/, "git checkout . throws away uncommitted work"],
    [/\bgit\s+(commit|push|merge)\b.*--no-verify\b/, "--no-verify skips the repo's own checks"],
    [/\bvercel\b.*(\s--prod\b|\s--production\b)/, "a production deploy"],
    [/\bvercel\s+(promote|rollback|rm|remove|alias|domains|dns)\b/, "changing production deployments, aliases or domains"],
    [/\bvercel\s+env\s+(rm|remove|add)\b/, "changing Vercel environment variables"],
    [/\bsupabase\s+db\s+reset\b.*--linked\b/, "resetting the linked (remote) Supabase database"],
    [/\bsupabase\s+(db\s+push|migration\s+repair|projects\s+delete|secrets\s+(set|unset))\b/, "changing the remote Supabase project"],
    [/\bprisma\s+migrate\s+(reset|deploy)\b/, "prisma migrate reset/deploy against the configured database"],
    [/\bprisma\s+db\s+push\b.*--accept-data-loss\b/, "prisma db push --accept-data-loss"],
    [/\bstripe\b.*(\s--live\b|\bsk_live_|\brk_live_)/, "Stripe live mode"],
    [/\bstripe\s+\w+\s+(delete|del)\b/, "deleting Stripe objects"],
  ];
  for (const [re, why] of rules) if (re.test(bare)) return why;
  if (/(?:^|[;&|(]\s*|\bnpx\s+)(psql|mysql|sqlite3|mongosh|mongo|supabase|turso|neonctl)\b/.test(bare) && /\b(drop\s+(table|database|schema)|truncate\s+|dropDatabase\s*\(|\.drop\s*\(|deleteMany\s*\(\s*\{\s*\}\s*\))/i.test(command)) return "dropping or emptying database objects";
  if (/\bsk_live_[A-Za-z0-9]{8,}|\brk_live_[A-Za-z0-9]{8,}/.test(command)) return "a live Stripe key on the command line";
  for (const host of ctx.productionHosts || []) {
    if (!host || !command.includes(host)) continue;
    if (/\b(curl|wget|http|https|xh)\b/.test(bare) && (/(-X|--request)\s*(POST|PUT|PATCH|DELETE)\b/i.test(bare) || /\s(-d|--data\S*|-F|--form\S*|--json|-T|--upload-file)\b/.test(bare) || /\b(POST|PUT|PATCH|DELETE)\b/.test(bare))) return `a write request to production (${host})`;
    if (/\b(playwright|probe-rls|probe-webhook)\b/.test(bare)) return `running tests or probes against production (${host})`;
  }
  if (ctx.onDefaultBranch && /\bgit\s+push\b/.test(bare) && !/\bgit\s+push\b.*\s\S+\s+\S+/.test(bare)) return "git push while on the default branch";
  return null;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let input = {};
  try { input = JSON.parse(readFileSync(0, "utf8")); } catch { process.exit(0); }
  const cwd = input.cwd || process.cwd();
  const command = input.tool_input?.command;
  if (typeof command !== "string") process.exit(0);
  let target = null, active = false;
  try { JSON.parse(readFileSync(join(cwd, ".prodproof/state.json"), "utf8")); active = true; } catch {}
  if (!active) process.exit(0);
  try { target = JSON.parse(readFileSync(join(cwd, ".prodproof/target.json"), "utf8")); } catch {}
  let onDefaultBranch = false;
  try {
    const run = (...a) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const branch = run("rev-parse", "--abbrev-ref", "HEAD");
    onDefaultBranch = branch === "main" || branch === "master";
  } catch {}
  const why = verdict(command, { productionHosts: target?.productionHosts, onDefaultBranch });
  if (why) {
    process.stderr.write(`Blocked by prodproof: ${why}.\nThis run only works on a local or preview copy and never changes production or throws away work. If this step is really needed, add it to .prodproof/MANUAL.md for the person to run themselves.\n`);
    process.exit(2);
  }
}
