# Isolated OPAQUE Worker/DO protocol

This directory is an isolated compatibility harness, not production account code.
Do not deploy it or expose it publicly. Account identifiers accepted by this probe
are test identifiers only; they are not authenticated Dropbox identities.

## Current protocol boundary

- The client creates registration/login requests and keeps its PIN and export key.
- The Worker creates OPAQUE server responses.
- The client submits only its OPAQUE registration record for persistence.
- The Durable Object stores the registration record per account and persists
  short-lived login server state.
- Login challenges expire after 60 seconds and are atomically consumed before
  server finalization, including failed finalization attempts.
- Login starts are limited to 20 per 15-minute account window.
- Durable Object storage survives Worker process restarts in the local Wrangler
  persistence directory.

The isolated Durable Object creates and persists a test server setup on first use.
That is intentionally a local proof convenience, **not** the production secret
management design. Production OPAQUE setup must remain fail-closed until its
server setup is provisioned as a protected Cloudflare secret.

## Verification status

The earlier Worker-only in-process probe passed registration, login, session-key
agreement, and stable export-key checks. It did not prove a client/server boundary.

The Worker/DO routes in this slice establish the server-side boundary, account
partitioning, persistent registration, expiring login state, atomic one-time
challenge consumption, and rate limiting. Browser integration, Worker restart,
replay/concurrency, and negative-case tests are still required before this
slice can be considered complete. Android WebView work must wait until those
browser tests pass.

No production account setup/recovery route, PIN endpoint, Worker secret, or
deployment is introduced here.

## Browser integration added (execution pending)

The isolated probe now includes a browser-served client harness and a Node/Playwright
runner. The runner is designed to execute browser registration, restart Wrangler
while retaining local Durable Object persistence, then perform login and verify the
client export key is stable. It also exercises wrong-PIN rejection, replay,
concurrent challenge completion, expiry, per-account registration isolation, and
login rate limiting.

The GitHub Actions workflow builds the pinned upstream Wasm, copies the generated
client module into the harness asset directory, installs headless Chromium, and
runs the browser integration runner. These checks are **implemented but not yet
verified as passing**; do not treat the protocol slice as complete until the
workflow succeeds and its logs have been reviewed.
