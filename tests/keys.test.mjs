import { test } from "node:test";
import assert from "node:assert/strict";
import { app, put, gitInit, run, jwt } from "./helpers.mjs";
import { classify } from "../scripts/verify-keys.mjs";

const T = "sk_test_" + "a".repeat(40), L = "sk_live_" + "a".repeat(40);

test("classifies Stripe keys by mode and blocks live secret keys", () => {
  assert.equal(classify("STRIPE_SECRET_KEY", T).level, "ok");
  const live = classify("STRIPE_SECRET_KEY", L);
  assert.equal(live.level, "block"); assert.equal(live.mode, "live");
  assert.equal(classify("STRIPE_KEY", "rk_live_" + "b".repeat(30)).level, "block");
  assert.equal(classify("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "pk_test_" + "c".repeat(30)).level, "ok");
  assert.equal(classify("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "pk_live_" + "c".repeat(30)).level, "warn");
});

test("Clerk keys are recognised by variable name despite sharing Stripe's prefix", () => {
  const c = classify("CLERK_SECRET_KEY", L);
  assert.equal(c.provider, "clerk"); assert.equal(c.level, "block");
  assert.equal(classify("CLERK_SECRET_KEY", T).provider, "clerk");
  assert.equal(classify("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "pk_live_abc").level, "warn");
});

test("Supabase keys are told apart by the role inside the JWT", () => {
  assert.equal(classify("NEXT_PUBLIC_SUPABASE_ANON_KEY", jwt({ role: "anon" })).level, "ok");
  assert.equal(classify("SUPABASE_SERVICE_ROLE_KEY", jwt({ role: "service_role" })).kind, "service-role key");
  const leaked = classify("NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY", jwt({ role: "service_role" }));
  assert.equal(leaked.level, "block"); assert.match(leaked.message, /shipped to every browser/);
  assert.equal(classify("NEXT_PUBLIC_SUPABASE_KEY", "sb_secret_" + "x".repeat(30)).level, "block");
});

test("any secret under a public prefix is blocked; public-by-design keys are not", () => {
  assert.equal(classify("NEXT_PUBLIC_OPENAI_KEY", "sk-" + "a".repeat(48)).level, "block");
  assert.equal(classify("NEXT_PUBLIC_STRIPE_SECRET", T).level, "block");
  assert.equal(classify("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co").level, "warn");
  assert.equal(classify("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321").level, "ok");
  assert.equal(classify("NEXT_PUBLIC_APP_URL", "http://localhost:3000").kind, "config");
  for (const k of ["VITE_OPENAI_KEY", "PUBLIC_OPENAI_KEY", "NUXT_PUBLIC_OPENAI_KEY", "EXPO_PUBLIC_OPENAI_KEY", "REACT_APP_OPENAI_KEY"]) assert.equal(classify(k, "sk-" + "a".repeat(48)).level, "block", k);
  assert.equal(classify("VITE_FIREBASE_PRIVATE_KEY", "-----BEGIN PRIVATE KEY-----\\nabc").level, "block");
  assert.equal(classify("FIREBASE_PRIVATE_KEY", "-----BEGIN PRIVATE KEY-----\\nabc").level, "ok");
});

test("database URLs: local ok, remote to confirm, production-looking blocked", () => {
  assert.equal(classify("MONGODB_URI", "mongodb://localhost:27017/app").level, "ok");
  assert.equal(classify("MONGODB_URI", "mongodb+srv://u:p@cluster0.abc.mongodb.net/app-dev").level, "warn");
  assert.equal(classify("MONGODB_URI", "mongodb+srv://u:p@cluster0.abc.mongodb.net/prod").level, "block");
  assert.equal(classify("DATABASE_URL", "postgresql://u:p@db.example.com:5432/x").level, "warn");
});

test("weak session secrets and placeholders", () => {
  assert.equal(classify("NEXTAUTH_SECRET", "short").level, "warn");
  assert.equal(classify("NEXTAUTH_SECRET", "x".repeat(44) + "Qz").level, "ok");
  assert.equal(classify("STRIPE_SECRET_KEY", "your-key-here").kind, "placeholder");
  assert.equal(classify("STRIPE_SECRET_KEY", "").kind, "placeholder");
});

test("CLI: never prints a secret value, exits 1 on a block, writes keys.json", () => {
  const dir = app({ ".env.local": `STRIPE_SECRET_KEY=${L}\nNEXT_PUBLIC_SUPABASE_ANON_KEY="${jwt({ role: "anon" })}"\n# comment\nexport OPENAI_API_KEY=sk-${"z".repeat(48)}\n`, ".env.example": "STRIPE_SECRET_KEY=\n" });
  const r = run("verify-keys.mjs", ["--dir", dir, "--write"]);
  assert.equal(r.code, 1);
  assert.match(r.out, /BLOCK\s+STRIPE_SECRET_KEY/); assert.match(r.out, /NOT safe to test/);
  assert.ok(!r.out.includes(L) && !r.out.includes("z".repeat(48)), "secret value leaked into output");
  assert.ok(!r.out.includes(".env.example"));
  const j = run("verify-keys.mjs", ["--dir", dir, "--json"]).json;
  assert.equal(j.summary.block, 1); assert.ok(!JSON.stringify(j).includes(L));
  const saved = run("contract.mjs", ["check", "setup", "--dir", dir, "--json"]).json;
  assert.ok(saved.missing.some((m) => /STRIPE_SECRET_KEY is unsafe: add it to "withheld"/.test(m)));
  put(dir, ".prodproof/target.json", { baseUrl: "http://localhost:3000", start: "npm run dev", withheld: ["STRIPE_SECRET_KEY"] });
  assert.ok(!run("contract.mjs", ["check", "setup", "--dir", dir, "--json"]).json.missing.some((m) => /unsafe/.test(m)));
});

test("CLI: a secret committed to git is blocked; an unignored env file is a warning", () => {
  const dir = app({ ".env": `STRIPE_SECRET_KEY=${T}\n` });
  gitInit(dir); put(dir, ".env.local", `STRIPE_WEBHOOK_SECRET=whsec_${"a".repeat(30)}\n`);
  const j = run("verify-keys.mjs", ["--dir", dir, "--json"]).json;
  const k = j.items.find((i) => i.name === "STRIPE_SECRET_KEY");
  assert.equal(k.level, "block"); assert.match(k.message, /committed to git/);
  assert.ok(j.items.some((i) => i.file === ".env.local" && /not in \.gitignore/.test(i.message)));
});

test("CLI: mixed live and test Stripe keys, and a missing webhook secret", () => {
  const dir = app({ ".env.local": `STRIPE_SECRET_KEY=${T}\nNEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_live_${"a".repeat(30)}\n` });
  const j = run("verify-keys.mjs", ["--dir", dir, "--json"]).json;
  assert.ok(j.items.some((i) => /mix live and test/.test(i.message)));
  assert.ok(j.items.some((i) => i.name === "STRIPE_WEBHOOK_SECRET" && i.level === "warn"));
});
