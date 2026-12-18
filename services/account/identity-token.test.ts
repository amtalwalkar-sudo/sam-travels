import { describe, expect, it, vi } from "vitest";
import { verifyDropboxIdToken } from "./src/index";

function base64Url(value: Uint8Array | string): string {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function signedDropboxToken(input: {
  privateKey: CryptoKey;
  kid?: string;
  issuer?: string;
  audience?: string;
  subject?: string;
  nonce?: string;
  expiresAt?: number;
  issuedAt?: number;
}): Promise<string> {
  const now = 1_900_000_000;
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT", kid: input.kid ?? "ci-ephemeral-key" }));
  const payload = base64Url(JSON.stringify({
    iss: input.issuer ?? "https://www.dropbox.com",
    aud: input.audience ?? "test-dropbox-client",
    sub: input.subject ?? "dbid:VerifiedFixtureSubject",
    exp: input.expiresAt ?? now + 300,
    iat: input.issuedAt ?? now,
    nonce: input.nonce ?? "expected-one-time-nonce",
  }));
  const signingInput = header + "." + payload;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    input.privateKey,
    new TextEncoder().encode(signingInput),
  );
  return signingInput + "." + base64Url(new Uint8Array(signature));
}

describe("Dropbox identity token verification", () => {
  async function fixture() {
    const pair = await crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true,
      ["sign", "verify"],
    );
    const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
    const jwksFetcher = vi.fn(async () => new Response(JSON.stringify({
      keys: [{ ...publicJwk, kid: "ci-ephemeral-key", alg: "RS256", use: "sig" }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    return { privateKey: pair.privateKey, jwksFetcher };
  }

  it("accepts a correctly signed Dropbox identity token and fetches the pinned issuer JWKS URL", async () => {
    const { privateKey, jwksFetcher } = await fixture();
    const token = await signedDropboxToken({ privateKey });
    await expect(verifyDropboxIdToken(token, "expected-one-time-nonce", "test-dropbox-client", 1_900_000_000, jwksFetcher))
      .resolves.toBe("dbid:VerifiedFixtureSubject");
    expect(jwksFetcher).toHaveBeenCalledWith("https://www.dropbox.com/.well-known/jwks", {
      headers: { Accept: "application/json" },
    });
  });

  it("rejects a token signed by a key absent from the issuer JWKS", async () => {
    const { privateKey, jwksFetcher } = await fixture();
    jwksFetcher.mockResolvedValue(new Response(JSON.stringify({ keys: [] }), { status: 200 }));
    const token = await signedDropboxToken({ privateKey });
    await expect(verifyDropboxIdToken(token, "expected-one-time-nonce", "test-dropbox-client", 1_900_000_000, jwksFetcher))
      .rejects.toThrow("oidc_signing_key_not_found");
  });

  it("rejects nonce, audience, issuer and signature mismatches", async () => {
    const { privateKey, jwksFetcher } = await fixture();
    const valid = await signedDropboxToken({ privateKey });
    await expect(verifyDropboxIdToken(valid, "different-nonce", "test-dropbox-client", 1_900_000_000, jwksFetcher))
      .rejects.toThrow("oidc_nonce_mismatch");
    const wrongAudience = await signedDropboxToken({ privateKey, audience: "another-client" });
    await expect(verifyDropboxIdToken(wrongAudience, "expected-one-time-nonce", "test-dropbox-client", 1_900_000_000, jwksFetcher))
      .rejects.toThrow("oidc_invalid_audience");
    const wrongIssuer = await signedDropboxToken({ privateKey, issuer: "https://attacker.invalid" });
    await expect(verifyDropboxIdToken(wrongIssuer, "expected-one-time-nonce", "test-dropbox-client", 1_900_000_000, jwksFetcher))
      .rejects.toThrow("oidc_invalid_issuer");
    const parts = valid.split(".");
    const tampered = parts[0] + "." + parts[1] + "." + base64Url(new Uint8Array(256));
    await expect(verifyDropboxIdToken(tampered, "expected-one-time-nonce", "test-dropbox-client", 1_900_000_000, jwksFetcher))
      .rejects.toThrow("oidc_invalid_signature");
  });
});
