/**
 * Isolated compatibility probe only. Never bind this Worker to production.
 * The build places wasm-bindgen's generated opaque.js and opaque_bg.wasm beside
 * this file. Wrangler treats the .wasm import as a precompiled WebAssembly.Module.
 */
import wasmModule from "./opaque_bg.wasm";
import initialize, * as opaque from "./opaque.js";

const initialized = initialize(wasmModule);
const PROBE_PASSWORD = "000000";
const USER_IDENTIFIER = "opaque-worker-compatibility-probe";

function equalBytes(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== "POST" || new URL(request.url).pathname !== "/self-test") {
      return new Response("not_found", { status: 404 });
    }

    try {
      await initialized;

      // Complete a full registration and login using the same compiled OPAQUE
      // core. The low-entropy probe password is synthetic and exists only here.
      const serverSetup = opaque.createServerSetup();
      const registrationStart = opaque.startClientRegistration({ password: PROBE_PASSWORD });
      const registrationResponse = opaque.createServerRegistrationResponse({
        serverSetup,
        userIdentifier: USER_IDENTIFIER,
        registrationRequest: registrationStart.registrationRequest,
      });
      const registrationFinish = opaque.finishClientRegistration({
        clientRegistrationState: registrationStart.clientRegistrationState,
        registrationResponse: registrationResponse.registrationResponse,
        password: PROBE_PASSWORD,
      });

      const loginStart = opaque.startClientLogin({ password: PROBE_PASSWORD });
      const serverLoginStart = opaque.startServerLogin({
        serverSetup,
        userIdentifier: USER_IDENTIFIER,
        registrationRecord: registrationFinish.registrationRecord,
        startLoginRequest: loginStart.startLoginRequest,
      });
      const clientLoginFinish = opaque.finishClientLogin({
        clientLoginState: loginStart.clientLoginState,
        loginResponse: serverLoginStart.loginResponse,
        password: PROBE_PASSWORD,
      });
      if (!clientLoginFinish) throw new Error("opaque_client_login_failed");

      const serverLoginFinish = opaque.finishServerLogin({
        finishLoginRequest: clientLoginFinish.finishLoginRequest,
        serverLoginState: serverLoginStart.serverLoginState,
      });

      if (!equalBytes(clientLoginFinish.sessionKey, serverLoginFinish.sessionKey)) {
        throw new Error("opaque_session_key_mismatch");
      }
      if (!equalBytes(registrationFinish.exportKey, clientLoginFinish.exportKey)) {
        throw new Error("opaque_export_key_not_stable");
      }

      return Response.json({
        ok: true,
        runtime: "cloudflare-worker",
        registration: "passed",
        login: "passed",
        sessionKeyAgreement: "passed",
        stableExportKey: "passed",
      }, { headers: { "Cache-Control": "no-store" } });
    } catch {
      // Do not return protocol internals, PINs, keys, or opaque error strings.
      return Response.json({ ok: false, error: "opaque_worker_probe_failed" }, {
        status: 500,
        headers: { "Cache-Control": "no-store" },
      });
    }
  },
};
