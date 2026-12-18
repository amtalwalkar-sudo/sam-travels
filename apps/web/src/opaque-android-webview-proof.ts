import { createCredentialVault } from "./secure-vault";

type OpaqueClient = {
  default: () => Promise<unknown>;
  createServerSetup: () => string;
  createServerRegistrationResponse: (input: {
    serverSetup: string;
    userIdentifier: string;
    registrationRequest: string;
  }) => { registrationResponse: string };
  finishClientRegistration: (input: {
    clientRegistrationState: string;
    registrationResponse: string;
    password: string;
  }) => { registrationRecord: string; exportKey: string };
  startClientRegistration: (input: { password: string }) => {
    clientRegistrationState: string;
    registrationRequest: string;
  };
  startClientLogin: (input: { password: string }) => {
    clientLoginState: string;
    startLoginRequest: string;
  };
  startServerLogin: (input: {
    serverSetup: string;
    userIdentifier: string;
    registrationRecord: string;
    startLoginRequest: string;
  }) => { serverLoginState: string; loginResponse: string };
  finishClientLogin: (input: {
    clientLoginState: string;
    loginResponse: string;
    password: string;
  }) => { finishLoginRequest: string; exportKey: string } | null;
  finishServerLogin: (input: {
    serverLoginState: string;
    finishLoginRequest: string;
  }) => unknown;
};

const proofServerPrefix = "opaque-android-webview-proof-server:";
const proofCredentialPrefix = "opaque-export-key:android-webview-proof:";

let opaquePromise: Promise<OpaqueClient> | undefined;
async function loadPinnedOpaqueClient(): Promise<OpaqueClient> {
  opaquePromise ??= (async () => {
    const opaqueModulePath: string = "/opaque/opaque.js";
    const client = await import(/* @vite-ignore */ opaqueModulePath) as OpaqueClient;
    await client.default();
    return client;
  })();
  return opaquePromise;
}

/**
 * Test-only local protocol peer: it exercises the exact pinned Serenity client
 * in Android WebView without exposing the PIN/export key to native code. Only
 * the client export key goes through the existing Android Keystore vault.
 * The local peer state is deliberately non-production test data.
 */
export function createOpaqueAndroidWebViewProof() {
  return {
    async register(pin: string, accountId: string): Promise<{ registered: boolean; secureVaultWrite: boolean }> {
      if (!/^\d{6}$/.test(pin) || !/^[a-zA-Z0-9_-]{1,64}$/.test(accountId)) {
        throw new Error("invalid_opaque_android_proof_input");
      }
      const vault = createCredentialVault();
      const opaque = await loadPinnedOpaqueClient();
      const serverSetup = opaque.createServerSetup();
      const started = opaque.startClientRegistration({ password: pin });
      const server = opaque.createServerRegistrationResponse({
        serverSetup,
        userIdentifier: accountId,
        registrationRequest: started.registrationRequest,
      });
      const finished = opaque.finishClientRegistration({
        clientRegistrationState: started.clientRegistrationState,
        registrationResponse: server.registrationResponse,
        password: pin,
      });
      await vault.set(proofServerPrefix + accountId, JSON.stringify({
        serverSetup,
        registrationRecord: finished.registrationRecord,
      }));
      await vault.set(proofCredentialPrefix + accountId, finished.exportKey);
      return { registered: true, secureVaultWrite: true };
    },

    async login(pin: string, accountId: string): Promise<{
      authenticated: boolean;
      storedExportKeyMatches: boolean;
    }> {
      if (!/^\d{6}$/.test(pin) || !/^[a-zA-Z0-9_-]{1,64}$/.test(accountId)) {
        throw new Error("invalid_opaque_android_proof_input");
      }
      const vault = createCredentialVault();
      const stored = await vault.get(proofServerPrefix + accountId);
      if (!stored) throw new Error("opaque_android_proof_registration_missing");
      const serverState = JSON.parse(stored) as { serverSetup: string; registrationRecord: string };
      const opaque = await loadPinnedOpaqueClient();
      const started = opaque.startClientLogin({ password: pin });
      const server = opaque.startServerLogin({
        serverSetup: serverState.serverSetup,
        userIdentifier: accountId,
        registrationRecord: serverState.registrationRecord,
        startLoginRequest: started.startLoginRequest,
      });
      const finished = opaque.finishClientLogin({
        clientLoginState: started.clientLoginState,
        loginResponse: server.loginResponse,
        password: pin,
      });
      if (!finished) throw new Error("opaque_android_proof_login_failed");
      opaque.finishServerLogin({
        serverLoginState: server.serverLoginState,
        finishLoginRequest: finished.finishLoginRequest,
      });
      const storedExportKey = await vault.get(proofCredentialPrefix + accountId);
      return {
        authenticated: true,
        storedExportKeyMatches: storedExportKey === finished.exportKey,
      };
    },

    async clear(accountId: string): Promise<void> {
      const vault = createCredentialVault();
      await vault.remove(proofCredentialPrefix + accountId);
      await vault.remove(proofServerPrefix + accountId);
    },
  };
}

declare global {
  interface Window {
    __opaqueAndroidProofBuild?: boolean;
    __opaqueAndroidWebViewProof?: ReturnType<typeof createOpaqueAndroidWebViewProof>;
  }
}
