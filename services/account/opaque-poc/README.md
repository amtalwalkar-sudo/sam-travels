# OPAQUE precompiled-Wasm Worker probe

This directory is an isolated compatibility probe, not production account code.
Do not deploy it or expose it publicly. It deliberately uses a synthetic
six-digit password only to exercise the protocol implementation end to end.

## Intended build

1. Pin the Serenity Kit OPAQUE source revision and its Cargo.lock.
2. Build its existing Rust crate for `wasm32-unknown-unknown`.
3. Run the matching `wasm-bindgen --target web` CLI against the compiled
   `opaque.wasm`, writing `opaque.js` and `opaque_bg.wasm` into this folder.
4. Keep the generated Wasm as a standalone file. Do not inline it as base64.
5. Run this Worker with Wrangler. Its static Wasm import must be compiled by
   Wrangler and passed to the generated wasm-bindgen initializer as a
   `WebAssembly.Module`.

The probe runs registration, login, server/client session-key agreement, and
stable client export-key checks inside the actual Worker runtime. A passing
local Node test or a successful TypeScript build is not a substitute for this
Worker-runtime execution.

## Current status

The probe source is in place, but the pinned upstream build, generated artifacts,
Wrangler execution, and automated CI job have not yet been completed. Browser
and Android WebView interoperability are separate required gates. No
production dependency, PIN endpoint, account setup/recovery route, or secret
configuration is introduced by this probe.
