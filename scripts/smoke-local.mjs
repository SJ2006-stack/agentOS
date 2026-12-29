#!/usr/bin/env node
/**
 * HTTP smoke checks against a running AgentOS server.
 * Usage: BASE_URL=http://127.0.0.1:3000 node scripts/smoke-local.mjs
 */
const BASE = (process.env.BASE_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");
const WAIT_MS = Number(process.env.SMOKE_WAIT_MS ?? 60_000);

async function waitForServer() {
  const start = Date.now();
  let lastError = "not started";
  while (Date.now() - start < WAIT_MS) {
    try {
      const res = await fetch(`${BASE}/api/os/heartbeat`);
      if (res.ok) return;
      lastError = `heartbeat ${res.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error(`server not ready at ${BASE}: ${lastError}`);
}

async function expectOk(path, init) {
  const res = await fetch(`${BASE}${path}`, init);
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`${init?.method ?? "GET"} ${path} -> ${res.status}: ${text.slice(0, 200)}`);
  }
  return { res, text };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

await waitForServer();

const home = await expectOk("/");
assert(
  home.text.includes("Spawn your first agent"),
  "landing page missing spawn CTA"
);

const os = await expectOk("/os");
assert(os.text.length > 0, "/os returned an empty body");

const demo = await expectOk("/demo");
assert(demo.text.length > 0, "/demo returned an empty body");

const verify = await expectOk("/api/os/verify");
const verifyJson = JSON.parse(verify.text);
for (const key of [
  "geminiConfigured",
  "hydraConfigured",
  "supabaseConfigured",
  "missingRequired",
]) {
  assert(key in verifyJson, `/api/os/verify missing ${key}`);
}

const heartbeatGet = await expectOk("/api/os/heartbeat");
const heartbeatGetJson = JSON.parse(heartbeatGet.text);
assert(heartbeatGetJson.ok === true, "GET /api/os/heartbeat did not return ok:true");

const heartbeatPost = await expectOk("/api/os/heartbeat", { method: "POST" });
const heartbeatPostJson = JSON.parse(heartbeatPost.text);
assert(heartbeatPostJson.ok === true, "POST /api/os/heartbeat did not return ok:true");

const status = await expectOk("/api/os/command", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ command: "status" }),
});
assert(
  status.text.includes("[kernel] DevFactory OS status"),
  "status command did not stream kernel status"
);

const hydra = await expectOk("/api/hydradb/verify");
const hydraJson = JSON.parse(hydra.text);
assert("configured" in hydraJson, "/api/hydradb/verify missing configured");

console.log(
  JSON.stringify(
    {
      ok: true,
      base: BASE,
      geminiConfigured: verifyJson.geminiConfigured,
      hydraConfigured: verifyJson.hydraConfigured,
      supabaseConfigured: verifyJson.supabaseConfigured,
    },
    null,
    2
  )
);
