#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
POC_DIR="$ROOT/services/account/opaque-poc"
WRANGLER_LOG="${RUNNER_TEMP:-/tmp}/opaque-wrangler.log"

# Build the same pinned upstream client used by the Android WebView proof.
bash "$ROOT/scripts/build-opaque-client-wasm.sh" "$POC_DIR"
mkdir -p "$POC_DIR/public"
cp "$POC_DIR/opaque.js" "$POC_DIR/opaque_bg.wasm" "$POC_DIR/public/"
cleanup() {
  rm -f "$POC_DIR/opaque.js" "$POC_DIR/opaque_bg.wasm" "$POC_DIR/opaque.d.ts"
  rm -f "$POC_DIR/public/opaque.js" "$POC_DIR/public/opaque_bg.wasm"
}
trap cleanup EXIT

cd "$ROOT"
npm install --no-save --package-lock=false playwright@1.57.0
npx playwright install --with-deps chromium
node scripts/opaque-browser-integration.mjs
