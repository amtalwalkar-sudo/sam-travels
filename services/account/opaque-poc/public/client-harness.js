import initialize, * as opaque from "./opaque.js";
await initialize();
const account = new URL(location.href).searchParams.get("account") || "browser-test";
const endpoint = action => `/v1/accounts/${encodeURIComponent(account)}/${action}`;
const output = document.querySelector("#result");
let lastCompletion;
async function post(action, payload) {
  const response = await fetch(endpoint(action), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
  let data = {};
  try { data = await response.json(); } catch {}
  return { status: response.status, data };
}
function readPin(value = document.querySelector("#pin").value) {
  if (!/^\d{6}$/.test(value)) throw new Error("invalid_test_pin");
  return value;
}
async function register(value = readPin()) {
  const started = opaque.startClientRegistration({ password: value });
  const response = await post("registration/start", { registrationRequest: started.registrationRequest });
  if (response.status !== 200) throw new Error(response.data.error || "registration_start_failed");
  const finished = opaque.finishClientRegistration({
    clientRegistrationState: started.clientRegistrationState,
    registrationResponse: response.data.registrationResponse,
    password: value,
  });
  const saved = await post("registration/finish", { registrationRecord: finished.registrationRecord });
  if (saved.status !== 200) throw new Error(saved.data.error || "registration_finish_failed");
  // Test export key remains client-only, in this browser tab.
  sessionStorage.setItem("opaque-export-key", finished.exportKey);
  return { registered: true };
}
async function prepare(value = readPin()) {
  const started = opaque.startClientLogin({ password: value });
  const response = await post("login/start", { startLoginRequest: started.startLoginRequest });
  if (response.status !== 200) return { status: response.status, error: response.data.error };
  const finished = opaque.finishClientLogin({
    clientLoginState: started.clientLoginState,
    loginResponse: response.data.loginResponse,
    password: value,
  });
  if (!finished) return { status: 401, error: "wrong_pin" };
  return {
    status: 200, challengeId: response.data.challengeId,
    finishLoginRequest: finished.finishLoginRequest, exportKey: finished.exportKey,
  };
}
async function complete(prepared) {
  const payload = { challengeId: prepared.challengeId, finishLoginRequest: prepared.finishLoginRequest };
  const response = await post("login/finish", payload);
  lastCompletion = payload;
  return response.status === 200
    ? { status: 200, authenticated: true, exportKeyMatches: sessionStorage.getItem("opaque-export-key") === prepared.exportKey }
    : { status: response.status, error: response.data.error };
}
async function login(value = readPin()) {
  const prepared = await prepare(value);
  return prepared.status === 200 ? complete(prepared) : prepared;
}
async function expiredCompletion() {
  const prepared = await prepare();
  if (prepared.status !== 200) return prepared;
  await new Promise(resolve => setTimeout(resolve, 3_500));
  return post("login/finish", { challengeId: prepared.challengeId, finishLoginRequest: prepared.finishLoginRequest });
}
async function rateLimit() {
  const results = await Promise.all(Array.from({ length: 22 }, () => {
    const started = opaque.startClientLogin({ password: readPin() });
    return post("login/start", { startLoginRequest: started.startLoginRequest });
  }));
  return results.filter(result => result.status === 429).length;
}
async function replay() {
  if (!lastCompletion) throw new Error("no_completed_login");
  return post("login/finish", lastCompletion);
}
async function tamperedCompletion() {
  const prepared = await prepare();
  if (prepared.status !== 200) return prepared;
  const altered = prepared.finishLoginRequest.slice(0, -1) + (prepared.finishLoginRequest.endsWith("A") ? "B" : "A");
  return post("login/finish", { challengeId: prepared.challengeId, finishLoginRequest: altered });
}
async function concurrentCompletion() {
  const prepared = await prepare();
  if (prepared.status !== 200) return prepared;
  const payload = { challengeId: prepared.challengeId, finishLoginRequest: prepared.finishLoginRequest };
  const results = await Promise.all([post("login/finish", payload), post("login/finish", payload)]);
  return results.map(item => item.status).sort((a,b) => a-b);
}
window.opaqueHarness = { register, login, replay, tamperedCompletion, concurrentCompletion, expiredCompletion, rateLimit, prepare, complete };
document.querySelector("#register").addEventListener("click", async () => {
  try { output.textContent = JSON.stringify(await register()); } catch { output.textContent = "Registration failed"; }
});
document.querySelector("#login").addEventListener("click", async () => {
  try { output.textContent = JSON.stringify(await login()); } catch { output.textContent = "Login failed"; }
});
