import { test } from "node:test";
import assert from "node:assert/strict";
import { app, put, gitInit, run } from "./helpers.mjs";
import { verdict } from "../scripts/hooks/guard.mjs";

test("guard blocks destructive and production-touching commands", () => {
  const blocked = [
    "rm -rf .", "rm -rf ~", "rm -fr /", "rm -rf .git", "rm -rf ./*", "cd app && rm -rf .env.local",
    "git push --force", "git push -f origin feature", "git push origin main", "git push --force-with-lease",
    "git reset --hard HEAD~1", "git clean -fd", "git checkout .", "git commit -m x --no-verify",
    "vercel --prod", "vercel deploy --prod", "npx vercel env rm STRIPE_SECRET_KEY production", "vercel alias set a b", "vercel rm my-app",
    "supabase db reset --linked", "supabase db push", "npx prisma migrate reset", "prisma migrate deploy", "prisma db push --accept-data-loss",
    "stripe trigger payment_intent.succeeded --live", "stripe customers delete cus_123", "stripe get /v1/balance --api-key sk_live_abcdefgh12345678",
    'psql "$DATABASE_URL" -c "DROP TABLE invoices"', 'psql -c "truncate users"', `mongosh "$MONGODB_URI" --eval "db.dropDatabase()"`, `mongosh --eval 'db.users.deleteMany({})'`,
    "curl -H 'Authorization: Bearer sk_live_abcdefgh12345678' https://api.stripe.com/v1/charges",
  ];
  for (const c of blocked) assert.ok(verdict(c), `should block: ${c}`);
});

test("guard lets ordinary work through", () => {
  const fine = [
    "rm -rf node_modules", "rm -rf .next", "rm -rf /tmp/prodproof-test-abc", "rm -r dist", "rm file.txt",
    "git push -u origin prodproof/review", "git push origin prodproof/review", "git status", "git commit -m 'fix: verify webhook signature'", "git checkout -b fix/rls", "git checkout main -- package.json",
    "vercel build", "vercel pull --environment=preview", "vercel env pull .env.local", "vercel", "vercel deploy",
    "supabase db reset", "supabase start", "supabase migration new fix_rls", "npx prisma migrate dev", "prisma generate",
    "stripe listen --forward-to localhost:3000/api/stripe/webhook", "stripe trigger customer.subscription.updated", "stripe customers list",
    'rg "DROP TABLE" supabase/migrations', "grep -r 'git push --force' docs", 'echo "never run rm -rf ~"', 'psql -c "select count(*) from invoices"',
    "npx playwright test", "npm test", "curl http://localhost:3000/api/health",
  ];
  for (const c of fine) assert.equal(verdict(c), null, `should allow: ${c}`);
});

test("guard protects the production host named in target.json, and plain git push on the default branch", () => {
  const ctx = { productionHosts: ["acme.com"] };
  assert.ok(verdict("curl -X POST https://acme.com/api/checkout -d '{}'", ctx));
  assert.ok(verdict("E2E_BASE_URL=https://acme.com npx playwright test", ctx));
  assert.equal(verdict("curl -sI https://acme.com", ctx), null);
  assert.equal(verdict("curl -X POST http://localhost:3000/api/checkout", ctx), null);
  assert.ok(verdict("git push", { onDefaultBranch: true }));
  assert.equal(verdict("git push", { onDefaultBranch: false }), null);
});

test("guard hook: silent outside a run, exit 2 with a reason inside one", () => {
  const dir = app({});
  const input = (cmd) => JSON.stringify({ cwd: dir, tool_name: "Bash", tool_input: { command: cmd } });
  assert.equal(run("hooks/guard.mjs", [], { input: input("git reset --hard") }).code, 0);
  run("contract.mjs", ["begin", "setup", "--dir", dir]);
  const r = run("hooks/guard.mjs", [], { input: input("git reset --hard") });
  assert.equal(r.code, 2); assert.match(r.err, /Blocked by prodproof: git reset --hard/);
  assert.equal(run("hooks/guard.mjs", [], { input: input("npm test") }).code, 0);
  assert.equal(run("hooks/guard.mjs", [], { input: "not json" }).code, 0);
});

test("stop hook: blocks an unfinished phase once, respects pause and stop_hook_active", () => {
  const dir = app({});
  const stop = (extra = {}) => run("hooks/stop-contract.mjs", [], { input: JSON.stringify({ cwd: dir, ...extra }) });
  assert.equal(stop().out, "");
  run("contract.mjs", ["begin", "map", "--dir", dir]);
  const r = stop(); assert.equal(r.code, 0); assert.equal(r.json.decision, "block"); assert.match(r.json.reason, /app-map\.md/);
  assert.equal(stop({ stop_hook_active: true }).out, "");
  run("contract.mjs", ["pause", "confirm the use-case list", "--dir", dir]);
  assert.equal(stop().out, "");
  run("contract.mjs", ["check", "map", "--dir", dir]);
  assert.equal(stop().json.decision, "block", "checking again resumes the phase");
});

test("session-start hook: silent without a run, summarises one in progress", () => {
  const dir = app({});
  const start = () => run("hooks/session-start.mjs", [], { input: JSON.stringify({ cwd: dir }) });
  assert.equal(start().out, "");
  run("contract.mjs", ["begin", "map", "--dir", dir]);
  const o = start().out;
  assert.match(o, /Current phase: map/); assert.match(o, /still needs/);
});
