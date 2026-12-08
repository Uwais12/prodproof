#!/usr/bin/env node
// Detects the target app's stack from its files. Read-only unless --write.
import { join } from "node:path";
import { parseArgs, help, finish, readJson, writeJson, exists, statePath, readText } from "./lib/util.mjs";

const args = parseArgs(process.argv.slice(2), { bool: ["write"] });
help(args, `
Usage: detect-stack.mjs [--dir <app>] [--write] [--json]
Detects framework, database, auth, payments, host, package manager, test runners and CI.
--write saves the result to .prodproof/stack.json
`);

export function detect(dir) {
  const pkg = readJson(join(dir, "package.json"));
  const deps = { ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) };
  const has = (...names) => names.find((n) => n in deps) || null;
  const ver = (n) => (deps[n] || "").replace(/^[\^~>=<\s]+/, "") || null;
  const any = (...paths) => paths.find((p) => exists(join(dir, p))) || null;

  const framework = has("next") ? "next" : has("@remix-run/react", "@remix-run/node", "@react-router/dev") ? "remix" : has("nuxt") ? "nuxt" : has("@sveltejs/kit") ? "sveltekit" : has("astro") ? "astro" : has("@tanstack/react-start", "@tanstack/start") ? "tanstack-start" : has("expo") ? "expo" : has("react-scripts") ? "create-react-app" : has("vite") ? "vite" : has("hono", "express", "fastify", "@nestjs/core", "koa", "elysia") ? "node-server" : null;
  const server = has("hono", "express", "fastify", "@nestjs/core", "koa", "elysia");
  const appDir = any("app", "src/app"), pagesDir = any("pages", "src/pages");
  const db = [];
  if (has("@supabase/supabase-js", "@supabase/ssr") || any("supabase/config.toml", "supabase/migrations")) db.push("supabase");
  if (has("mongodb", "mongoose")) db.push("mongodb");
  if (has("prisma", "@prisma/client")) db.push("prisma");
  if (has("drizzle-orm")) db.push("drizzle");
  if (has("pg", "postgres", "@neondatabase/serverless", "@vercel/postgres")) db.push("postgres");
  if (has("firebase", "firebase-admin")) db.push("firebase");
  if (has("convex")) db.push("convex");
  if (has("mysql2", "@planetscale/database")) db.push("mysql");
  if (has("@libsql/client", "better-sqlite3")) db.push("sqlite");
  if (has("@aws-sdk/client-dynamodb")) db.push("dynamodb");
  if (has("pocketbase")) db.push("pocketbase");
  if (has("appwrite", "node-appwrite")) db.push("appwrite");
  const auth = [];
  if (has("@clerk/nextjs", "@clerk/clerk-react")) auth.push("clerk");
  if (has("next-auth", "@auth/core", "@auth/nextjs")) auth.push("nextauth");
  if (has("better-auth")) auth.push("better-auth");
  if (has("@auth0/nextjs-auth0", "@auth0/auth0-react", "auth0")) auth.push("auth0");
  if (has("@kinde-oss/kinde-auth-nextjs")) auth.push("kinde");
  if (has("@workos-inc/authkit-nextjs", "@workos-inc/node")) auth.push("workos");
  if (has("lucia")) auth.push("lucia");
  if (db.includes("supabase") && auth.length === 0) auth.push("supabase-auth");
  if (has("firebase", "firebase-admin") && auth.length === 0) auth.push("firebase-auth");
  const payments = [];
  if (has("stripe", "@stripe/stripe-js")) payments.push("stripe");
  if (has("@lemonsqueezy/lemonsqueezy.js")) payments.push("lemonsqueezy");
  if (has("@paddle/paddle-node-sdk", "@paddle/paddle-js")) payments.push("paddle");
  if (has("@polar-sh/sdk", "@polar-sh/nextjs")) payments.push("polar");
  if (has("razorpay")) payments.push("razorpay");
  if (has("@paypal/paypal-server-sdk", "@paypal/react-paypal-js")) payments.push("paypal");
  const host = any("vercel.json", ".vercel") || has("@vercel/functions", "@vercel/analytics") ? "vercel" : any("netlify.toml") ? "netlify" : any("wrangler.toml", "wrangler.jsonc", "wrangler.json") ? "cloudflare" : any("railway.json", "railway.toml") ? "railway" : any("render.yaml") ? "render" : any("firebase.json") ? "firebase-hosting" : any("fly.toml") ? "fly" : any("Dockerfile") ? "docker" : null;
  const packageManager = any("pnpm-lock.yaml") ? "pnpm" : any("yarn.lock") ? "yarn" : any("bun.lockb", "bun.lock") ? "bun" : pkg ? "npm" : null;
  const tests = [];
  if (has("vitest")) tests.push("vitest");
  if (has("jest")) tests.push("jest");
  if (has("@playwright/test")) tests.push("playwright");
  if (has("cypress")) tests.push("cypress");
  if (/node\s+--test|tsx\s+--test/.test(JSON.stringify(pkg?.scripts || {}))) tests.push("node:test");
  const lint = [has("eslint") && "eslint", has("@biomejs/biome") && "biome", has("prettier") && "prettier"].filter(Boolean);
  const vercelJson = readJson(join(dir, "vercel.json"));
  const middleware = any("middleware.ts", "middleware.js", "src/middleware.ts", "src/middleware.js", "proxy.ts", "src/proxy.ts");

  const stack = {
    name: pkg?.name || null,
    framework, frameworkVersion: framework ? ver(framework === "sveltekit" ? "@sveltejs/kit" : framework) : null,
    server,
    router: framework === "next" ? (appDir ? "app" : pagesDir ? "pages" : null) : null,
    react: ver("react"), typescript: Boolean(has("typescript") || any("tsconfig.json")),
    db, auth, payments, host, packageManager, tests, lint,
    ci: any(".github/workflows") ? "github-actions" : null,
    monitoring: has("@sentry/nextjs", "@sentry/node") ? "sentry" : null,
    rateLimit: has("@upstash/ratelimit") ? "upstash" : null,
    validation: has("zod", "valibot", "yup"),
    middleware, crons: (vercelJson?.crons || []).map((c) => c.path),
    conventions: ["AGENTS.md", "CLAUDE.md", "DOCS.md", "CONTRIBUTING.md"].filter((f) => exists(join(dir, f))),
    scripts: Object.keys(pkg?.scripts || {}),
  };
  const notes = [];
  if (!pkg) notes.push("No package.json here: run from the app's root.");
  if (pkg && db.length === 0) notes.push("No database client found.");
  if (pkg && tests.length === 0) notes.push("No test runner installed yet.");
  if (pkg && !stack.ci) notes.push("No CI workflow.");
  if (readText(join(dir, "AGENTS.md")).includes("node_modules/next/dist/docs")) notes.push("AGENTS.md says to read the bundled Next.js docs before writing Next code: do that.");
  // Every JS/TS web app gets the full method. "deep" lists the parts with a dedicated reference file and probe;
  // the rest are audited with the any-stack reference.
  const DEEP = { framework: ["next"], db: ["supabase", "mongodb"], auth: ["clerk", "supabase-auth", "nextauth"], payments: ["stripe"], host: ["vercel"] };
  const parts = [["framework", framework ? [framework] : []], ["db", db], ["auth", auth], ["payments", payments], ["host", host ? [host] : []]];
  stack.deep = parts.flatMap(([k, v]) => v.filter((x) => DEEP[k].includes(x)));
  stack.general = parts.flatMap(([k, v]) => v.filter((x) => !DEEP[k].includes(x)));
  stack.supported = Boolean(pkg && (framework || server));
  if (pkg && !stack.supported) notes.push("No web framework found in package.json: only the key, bundle and header checks apply.");
  if (stack.general.length) notes.push(`Audited with the general method (no dedicated reference yet): ${stack.general.join(", ")}.`);
  stack.notes = notes;
  return stack;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const stack = detect(args.dir);
  if (args.write) writeJson(statePath(args.dir, "stack.json"), stack);
  const line = (k, v) => `${k.padEnd(16)} ${Array.isArray(v) ? (v.length ? v.join(", ") : "none") : v ?? "none"}`;
  const text = [
    line("framework", stack.framework ? `${stack.framework} ${stack.frameworkVersion || ""}${stack.router ? ` (${stack.router} router)` : ""}` : null),
    line("database", stack.db), line("auth", stack.auth), line("payments", stack.payments), line("host", stack.host),
    line("deep checks", stack.deep), line("general checks", stack.general),
    line("package manager", stack.packageManager), line("tests", stack.tests), line("lint", stack.lint), line("ci", stack.ci),
    line("crons", stack.crons), line("conventions", stack.conventions), "",
    ...stack.notes.map((n) => `note: ${n}`),
    args.write ? `\nSaved .prodproof/stack.json` : "",
  ].join("\n");
  finish(args, stack, text, stack.name === null && !stack.framework ? 1 : 0);
}
