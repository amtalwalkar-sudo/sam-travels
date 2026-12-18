import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFile, writeFile, rm } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import initializeOpaque, * as opaque from "../services/account/src/opaque.js";

const devVars = new URL("../services/account/.dev.vars", import.meta.url);
await initializeOpaque(new Uint8Array(await readFile(new URL("../services/account/src/opaque_bg.wasm", import.meta.url))));
const serverSetup = opaque.createServerSetup();
await writeFile(devVars, [
  "DROPBOX_CLIENT_ID=android-worker-e2e-client",
  "ALLOWED_ORIGINS=https://localhost",
  "OPAQUE_SERVER_SETUP=" + serverSetup,
  "ACCOUNT_KEY_WRAPPING_SECRET=" + randomBytes(32).toString("base64url"),
  "ACCOUNT_KEY_WRAPPING_KEY_ID=account-wrap-v1",
  "ACCOUNT_TEST_MODE=1",
  "ACCOUNT_TEST_JWKS_URL=http://127.0.0.1:8788/.well-known/jwks",
  "",
].join("\n"), { mode: 0o600 });

let jwk;
const jwks = createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "https://localhost");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") { res.writeHead(204).end(); return; }
  if (req.method === "POST" && req.url === "/jwks") {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    try { jwk = JSON.parse(Buffer.concat(chunks).toString()); if (!jwk.n || !jwk.e) throw Error(); res.writeHead(204).end(); }
    catch { res.writeHead(400).end("invalid_jwk"); }
    return;
  }
  if (req.method === "GET" && req.url === "/.well-known/jwks") {
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ keys: jwk ? [{ ...jwk, kid: "android-worker-test-key", alg: "RS256", use: "sig" }] : [] }));
    return;
  }
  res.writeHead(404).end();
});
jwks.listen(8788, "0.0.0.0");
const worker = spawn("npx", ["wrangler", "dev", "--local", "--ip", "0.0.0.0", "--port", "8787", "--config", "services/account/wrangler.toml"], {
  cwd: new URL("../", import.meta.url), stdio: ["ignore", "pipe", "pipe"], env: process.env,
});
let output = "";
worker.stdout.on("data", x => output += x.toString());
worker.stderr.on("data", x => output += x.toString());
try {
  let ready = false;
  for (let i = 0; i < 90; i++) {
    if (worker.exitCode !== null) throw Error("Wrangler exited: " + output);
    try {
      const r = await fetch("http://127.0.0.1:8787/identity/challenge", { method: "POST", headers: { Origin: "https://localhost" }, body: "{}" });
      if (r.status === 200) { ready = true; break; }
    } catch {}
    await delay(1000);
  }
  if (!ready) throw Error("Local account Worker failed to start: " + output);
  const test = spawn("adb", ["shell", "am", "instrument", "-w", "-e", "class", "in.samtravels.app.OpaqueAndroidWebViewVaultAcceptanceTest", "-e", "accountWorkerUrl", "http://10.0.2.2:8787", "-e", "jwksFixtureUrl", "http://10.0.2.2:8788/jwks", "in.samtravels.app.test/androidx.test.runner.AndroidJUnitRunner"], { stdio: "inherit" });
  const code = await new Promise((resolve, reject) => { test.on("error", reject); test.on("exit", resolve); });
  if (code !== 0) throw Error("Android account Worker OPAQUE acceptance failed: " + code);
} finally {
  worker.kill("SIGTERM");
  jwks.close();
  await rm(devVars, { force: true });
}
