import { describe, expect, it, vi } from "vitest";
import { DropboxBackupClient } from "../packages/features/backup";
import type { CredentialVault } from "../packages/core/src/credentials";

class MemoryVault implements CredentialVault {
  values = new Map<string, string>();
  async get(name: string) { return this.values.get(name); }
  async set(name: string, value: string) { this.values.set(name, value); }
  async remove(name: string) { this.values.delete(name); }
}
describe("Dropbox OAuth gateway boundary", () => {
  it("creates the OAuth authorization URL without an app-level network toggle", async () => {
    const fetcher = vi.fn();
    const client = new DropboxBackupClient(new MemoryVault(), "test-client", "samtravels://oauth", fetcher);
    await expect(client.beginAuthorization()).resolves.toContain("oauth2/authorize");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("allows local disconnect while offline without making an OAuth request", async () => {
    const vault = new MemoryVault();
    vault.values.set("dropbox.oauth.tokens.v1", JSON.stringify({ accessToken: "access", refreshToken: "refresh", expiresAt: Date.now() + 60_000 }));
    const fetcher = vi.fn();
    const client = new DropboxBackupClient(vault, "test-client", "samtravels://oauth", fetcher, () => false);
    const result = await client.disconnect();
    expect(result.revoked).toBe(false);
    expect(await client.isConnected()).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("validates OAuth state and stores the refresh token in the secure vault", async () => {
    const vault = new MemoryVault();
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      access_token: "access",
      refresh_token: "refresh",
      expires_in: 3600,
      token_type: "bearer",
    }), { status: 200, headers: { "content-type": "application/json" } }));
    const client = new DropboxBackupClient(vault, "test-client", "samtravels://oauth", fetcher);
    const authorization = new URL(await client.beginAuthorization());
    const state = authorization.searchParams.get("state")!;
    await expect(client.completeAuthorization("code", "wrong-state")).rejects.toThrow("dropbox_oauth_state_mismatch");
    expect(fetcher).not.toHaveBeenCalled();
    await client.completeAuthorization("code", state);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(await client.isConnected()).toBe(true);
    expect(vault.values.has("dropbox.oauth.tokens.v1")).toBe(true);
    expect(vault.values.has("dropbox.oauth.pending.v1")).toBe(false);
  });

  it("commits Dropbox credentials only after the account Worker verifies OIDC and issues a session", async () => {
    const vault = new MemoryVault();
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        access_token: "access", refresh_token: "refresh", expires_in: 3600,
        token_type: "bearer", id_token: "signed-dropbox-id-token",
      }), { status: 200, headers: { "content-type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        accountId: "dbid:AAH4f99T0taONIb-OurWxbNQ6ywGRopQngc",
        sessionToken: "A".repeat(43), expiresAt: Date.now() + 900_000, verifiedAt: new Date().toISOString(),
      }), { status: 200, headers: { "content-type": "application/json" } }));
    const client = new DropboxBackupClient(vault, "test-client", "samtravels://oauth", fetcher);
    const transactionId = "123e4567-e89b-12d3-a456-426614174000";
    const proof = { transactionId, nonce: "N".repeat(43) };
    const authorization = new URL(await client.beginAuthorization(proof));
    const completed = await client.completeAuthorization("code", authorization.searchParams.get("state")!);
    expect(completed).toMatchObject({ transactionId, idToken: "signed-dropbox-id-token" });
    expect(await client.isConnected()).toBe(false);
    const session = await client.verifyIdentityProof(completed!, "https://account.example");
    expect(session.accountId).toBe("dbid:AAH4f99T0taONIb-OurWxbNQ6ywGRopQngc");
    expect(session.sessionToken).toBe("A".repeat(43));
    expect(await client.isConnected()).toBe(false);
    await client.commitIdentityAuthorization(transactionId);
    expect(await client.isConnected()).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1][0]).toBeInstanceOf(URL);
    expect(String(fetcher.mock.calls[1][0])).toBe("https://account.example/identity/verify");
  });

  it("uses the browser fetch global with its required receiver when no adapter is injected", async () => {
    const vault = new MemoryVault();
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      access_token: "browser-access",
      refresh_token: "browser-refresh",
      expires_in: 3600,
      token_type: "bearer",
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetcher);
    try {
      const client = new DropboxBackupClient(vault, "test-client", "http://localhost/oauth");
      const authorization = new URL(await client.beginAuthorization());
      await client.completeAuthorization("code", authorization.searchParams.get("state")!);
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(await client.isConnected()).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("refreshes expired access tokens before listing and paginates history", async () => {
    const vault = new MemoryVault();
    vault.values.set("dropbox.oauth.tokens.v1", JSON.stringify({
      accessToken: "expired",
      refreshToken: "refresh",
      expiresAt: 0,
    }));
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "fresh", expires_in: 3600, token_type: "bearer" }), { status: 200 }))
      .mockResolvedValueOnce(new Response("{}", { status: 409 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ entries: [], has_more: true, cursor: "next" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ entries: [{ ".tag": "file", name: "backup.stbackup", path_display: "/SamTravelsBackups/backup.stbackup", server_modified: "2026-11-04T00:00:00Z", size: 100 }], has_more: false, cursor: "done" }), { status: 200 }));
    const client = new DropboxBackupClient(vault, "test-client", "samtravels://oauth", fetcher);
    const backups = await client.listBackups();
    expect(backups).toHaveLength(1);
    expect(backups[0].name).toBe("backup.stbackup");
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(fetcher.mock.calls[0][0]).toBe("https://api.dropboxapi.com/oauth2/token");
    expect(vault.values.get("dropbox.oauth.tokens.v1")).toContain("fresh");
  });

  it("retries transient Dropbox failures and preserves the selected known-good backup during retention", async () => {
    const vault = new MemoryVault();
    vault.values.set("dropbox.oauth.tokens.v1", JSON.stringify({
      accessToken: "access",
      refreshToken: "refresh",
      expiresAt: Date.now() + 3_600_000,
    }));
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response("busy", { status: 503 }))
      .mockResolvedValueOnce(new Response("exists", { status: 409 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        entries: [
          { ".tag": "file", name: "old.stbackup", path_display: "/SamTravelsBackups/old.stbackup", server_modified: "2026-11-01T00:00:00Z", size: 100 },
          { ".tag": "file", name: "keep.stbackup", path_display: "/SamTravelsBackups/keep.stbackup", server_modified: "2026-11-02T00:00:00Z", size: 100 },
          { ".tag": "file", name: "newest.stbackup", path_display: "/SamTravelsBackups/newest.stbackup", server_modified: "2026-11-03T00:00:00Z", size: 100 },
        ],
        has_more: false,
        cursor: "done",
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response("{}", { status: 200 }));
    const client = new DropboxBackupClient(vault, "test-client", "samtravels://oauth", fetcher);
    const deleted = await client.applyRetention(1, ["/SamTravelsBackups/keep.stbackup"]);
    expect(deleted).toEqual(["/SamTravelsBackups/old.stbackup"]);
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it("retries a transient refresh-token failure before issuing Dropbox listing requests", async () => {
    const vault = new MemoryVault();
    vault.values.set("dropbox.oauth.tokens.v1", JSON.stringify({
      accessToken: "expired",
      refreshToken: "refresh",
      expiresAt: 0,
    }));
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response("temporarily unavailable", { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        access_token: "fresh", expires_in: 3600, token_type: "bearer",
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response("already exists", { status: 409 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        entries: [], has_more: false, cursor: "done",
      }), { status: 200 }));
    const client = new DropboxBackupClient(vault, "test-client", "samtravels://oauth", fetcher);

    await expect(client.listBackups()).resolves.toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(fetcher.mock.calls[0][0]).toBe("https://api.dropboxapi.com/oauth2/token");
    expect(fetcher.mock.calls[1][0]).toBe("https://api.dropboxapi.com/oauth2/token");
    expect(fetcher.mock.calls[2][0]).toBe("https://api.dropboxapi.com/2/files/create_folder_v2");
    expect(fetcher.mock.calls[3][0]).toBe("https://api.dropboxapi.com/2/files/list_folder");
    expect(vault.values.get("dropbox.oauth.tokens.v1")).toContain("fresh");
  });

  it("does not replay a one-use OAuth authorization code after a transient token-endpoint failure", async () => {
    const vault = new MemoryVault();
    const fetcher = vi.fn(async () => new Response("temporarily unavailable", { status: 503 }));
    const client = new DropboxBackupClient(vault, "test-client", "samtravels://oauth", fetcher);
    const authorization = new URL(await client.beginAuthorization());

    await expect(client.completeAuthorization("single-use-code", authorization.searchParams.get("state")!))
      .rejects.toThrow("dropbox_http_503");
    expect(fetcher).toHaveBeenCalledOnce();
    expect(vault.values.has("dropbox.oauth.pending.v1")).toBe(true);
    expect(vault.values.has("dropbox.oauth.tokens.v1")).toBe(false);
  });

  it("requests Dropbox OIDC with a server-issued nonce and returns the ID token only as an identity proof", async () => {
    const vault = new MemoryVault();
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      access_token: "access",
      refresh_token: "refresh",
      expires_in: 3600,
      token_type: "bearer",
      id_token: "signed-dropbox-id-token",
    }), { status: 200, headers: { "content-type": "application/json" } }));
    const client = new DropboxBackupClient(vault, "test-client", "samtravels://oauth", fetcher);
    const challenge = {
      transactionId: "123e4567-e89b-42d3-a456-426614174000",
      nonce: "server-issued-nonce-which-is-long-enough-123",
    };
    const authorization = new URL(await client.beginAuthorization(challenge));
    expect(authorization.searchParams.get("scope")).toContain("openid");
    expect(authorization.searchParams.get("scope")).toContain("profile");
    expect(authorization.searchParams.get("nonce")).toBe(challenge.nonce);

    const proof = await client.completeAuthorization("code", authorization.searchParams.get("state")!);
    expect(proof).toEqual({ transactionId: challenge.transactionId, idToken: "signed-dropbox-id-token" });
    expect(await client.isConnected()).toBe(false);
    expect(vault.values.has("dropbox.oauth.tokens.v1")).toBe(false);
    await client.commitIdentityAuthorization(challenge.transactionId);
    expect(await client.isConnected()).toBe(true);
    expect(vault.values.get("dropbox.oauth.tokens.v1")).not.toContain("signed-dropbox-id-token");
  });

  it("does not persist Dropbox credentials when account identity verification is rejected", async () => {
    const vault = new MemoryVault();
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      access_token: "access",
      refresh_token: "refresh",
      expires_in: 3600,
      token_type: "bearer",
      id_token: "present-but-unverified-id-token",
    }), { status: 200, headers: { "content-type": "application/json" } }));
    const client = new DropboxBackupClient(vault, "test-client", "samtravels://oauth", fetcher);
    const challenge = {
      transactionId: "123e4567-e89b-42d3-a456-426614174000",
      nonce: "server-issued-nonce-which-is-long-enough-123",
    };
    const authorization = new URL(await client.beginAuthorization(challenge));
    const proof = await client.completeAuthorization("code", authorization.searchParams.get("state")!);
    expect(proof?.idToken).toBe("present-but-unverified-id-token");
    await client.discardIdentityAuthorization(proof?.transactionId);
    expect(await client.isConnected()).toBe(false);
    expect(vault.values.has("dropbox.oauth.tokens.v1")).toBe(false);
    await expect(client.commitIdentityAuthorization(challenge.transactionId))
      .rejects.toThrow("dropbox_identity_authorization_not_pending");
  });

  it("fails closed when Dropbox omits the ID token during an identity authorization", async () => {
    const vault = new MemoryVault();
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      access_token: "access",
      refresh_token: "refresh",
      expires_in: 3600,
      token_type: "bearer",
    }), { status: 200, headers: { "content-type": "application/json" } }));
    const client = new DropboxBackupClient(vault, "test-client", "samtravels://oauth", fetcher);
    const challenge = {
      transactionId: "123e4567-e89b-42d3-a456-426614174000",
      nonce: "server-issued-nonce-which-is-long-enough-123",
    };
    const authorization = new URL(await client.beginAuthorization(challenge));
    await expect(client.completeAuthorization("code", authorization.searchParams.get("state")!))
      .rejects.toThrow("dropbox_oidc_id_token_missing");
    expect(await client.isConnected()).toBe(false);
  });

  it("creates a PKCE authorization request without an app-level policy", async () => {
    const client = new DropboxBackupClient(new MemoryVault(), "test-client", "samtravels://oauth", vi.fn());
    const authorization = new URL(await client.beginAuthorization());
    expect(authorization.origin).toBe("https://www.dropbox.com");
    expect(authorization.searchParams.get("code_challenge_method")).toBe("S256");
    expect(authorization.searchParams.get("token_access_type")).toBe("offline");
    expect(authorization.searchParams.get("scope")).toContain("files.content.write");
  });
});
