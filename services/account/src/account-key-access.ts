import type { DurableObjectState } from "./index";
import { bootstrapAccountKey } from "./account-key-bootstrap";
import { WorkerSecretAccountKeyVault, type AccountKeyVaultConfig, type ProtectedAccountKey } from "./account-key-vault";

const GRANT_PREFIX = "account:key-access-grant:"
const ENVELOPE_KEY = "account:key-envelope";
const GRANT_TTL_MS = 60_000;

type GrantRecord = { digest: string; expiresAt: number };
type EnvelopeRecord = { envelope: ProtectedAccountKey; createdAt: number };

function encode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
}
async function digest(token: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

/** A grant is issued only after the OPAQUE server has verified the login finish. */
export async function issueOpaqueAccountKeyGrant(state: DurableObjectState): Promise<string> {
  const token = encode(crypto.getRandomValues(new Uint8Array(32)));
  const tokenDigest = await digest(token);
  await state.storage.put(GRANT_PREFIX + tokenDigest, { digest: tokenDigest, expiresAt: Date.now() + GRANT_TTL_MS } satisfies GrantRecord);
  return token;
}

/**
 * Consumes the OPAQUE grant and provisions-or-recovers the same account ARK.
 * The envelope is account-bound by AES-GCM AAD and only ciphertext is persisted.
 */
export async function handleAccountKeyAccess(
  state: DurableObjectState,
  config: AccountKeyVaultConfig,
  request: Request,
): Promise<Response> {
  const accountId = new URL(request.url).searchParams.get("account") ?? "";
  if (!/^dbid:[A-Za-z0-9_-]{8,}$/.test(accountId)) {
    return Response.json({ error: "account_identity_invalid" }, { status: 401 });
  }
  let body: { grant?: unknown };
  try {
    body = await request.json() as typeof body;
  } catch {
    return Response.json({ error: "invalid_request" }, { status: 400 });
  }
  if (!body || typeof body.grant !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(body.grant)) {
    return Response.json({ error: "opaque_grant_required" }, { status: 401 });
  }

  try {
    const vault = new WorkerSecretAccountKeyVault(config);
    const grantDigest = await digest(body.grant);
    const pendingGrant = await state.storage.get<GrantRecord>(GRANT_PREFIX + grantDigest);
    if (!pendingGrant || pendingGrant.expiresAt <= Date.now()) {
      return Response.json({ error: "opaque_grant_expired_or_consumed" }, { status: 401 });
    }
    // Fail closed before consuming the grant if the wrapping secret is missing.
    const candidate = await state.storage.get<EnvelopeRecord>(ENVELOPE_KEY)
      ? undefined : await bootstrapAccountKey(vault, accountId);
    const result = await state.storage.transaction(async txn => {
      const grantKey = GRANT_PREFIX + grantDigest;
      const grant = await txn.get<GrantRecord>(grantKey);
      if (!grant || grant.expiresAt <= Date.now() || grant.digest !== grantDigest) {
        return { error: "opaque_grant_expired_or_consumed" } as const;
      }
      await txn.delete(grantKey);
      let record = await txn.get<EnvelopeRecord>(ENVELOPE_KEY);
      if (!record) {
        if (!candidate) return { error: "account_key_bootstrap_unavailable" } as const;
        record = { envelope: candidate, createdAt: Date.now() };
        await txn.put(ENVELOPE_KEY, record);
      }
      const ark = await vault.unwrapAccountKey(record.envelope, {
        accountId, purpose: "sam-travels-account-recovery-key",
      });
      try {
        return { ark: encode(ark) } as const;
      } finally {
        ark.fill(0);
      }
    });
    if ("error" in result) return Response.json({ error: result.error }, { status: 401 });
    return Response.json({ accountRecoveryKey: result.ark }, {
      headers: { "Cache-Control": "no-store", "Pragma": "no-cache" },
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "";
    return Response.json({
      error: reason === "account_key_vault_unavailable"
        ? "account_key_vault_unavailable" : "account_key_access_failed",
    }, { status: reason === "account_key_vault_unavailable" ? 503 : 400 });
  }
}
