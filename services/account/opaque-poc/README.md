# OPAQUE precompiled-Wasm Worker probe

This directory is an isolated compatibility probe, not production account code.
Do not deploy it or expose it publicly. It deliberately uses a synthetic
six-digit password only to exercise the protocol implementation end to end.

## Verified Worker-runtime result

The pinned upstream Serenity Kit source revision
`e7b7664bcd0ad80453a4fa256b08f7f67791f949` builds for
`wasm32-unknown-unknown`. The generated wasm-bindgen glue is initialized from
a statically imported, precompiled `WebAssembly.Module` in the local Wrangler
Cloudflare Worker runtime.

The CI probe completed successfully and verified:

- OPAQUE registration.
- OPAQUE login.
- Client/server session-key agreement.
- Stable client export key between registration and login.

This is a **Worker-runtime core compatibility proof only**. The current probe
runs both client and server protocol calls inside the isolated test Worker. It
does not yet prove that a separately built browser client or Android WebView
client can interoperate with a persistent Worker-side registration record.
It also does not test real user PINs, production setup/recovery, persistence,
rate limiting, or production deployment.

## Next required proof

Before enabling any production PIN setup or recovery path, add separate client
runs for browser and the actual Android WebView, talking to the Worker through
the same request/response protocol. Verify registration and login in both
directions against the same account-scoped test registration record, with
byte-identical client export keys. Include wrong-PIN, tampered-message,
account-binding, replay/expiry, restart/persistence, and concurrency cases.
Measure realistic Android memory and runtime behavior and pin/review the
ciphersuite and Argon2id configuration.

The Worker must never receive the PIN or client export key. Keep all generated
Wasm/glue artifacts temporary and remove them after the probe. No production
dependency, PIN endpoint, account setup/recovery route, or secret
configuration is introduced by this probe.
