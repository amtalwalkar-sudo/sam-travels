#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
POC_DIR="$ROOT/services/account/opaque-poc"
SOURCE_DIR="${RUNNER_TEMP:-/tmp}/serenity-opaque-source"
TARGET_DIR="${RUNNER_TEMP:-/tmp}/serenity-opaque-target"
WRANGLER_LOG="${RUNNER_TEMP:-/tmp}/opaque-wrangler.log"
UPSTREAM_REV="e7b7664bcd0ad80453a4fa256b08f7f67791f949"

rm -rf "$SOURCE_DIR" "$TARGET_DIR"
git clone --filter=blob:none https://github.com/serenity-kit/opaque.git "$SOURCE_DIR"
git -C "$SOURCE_DIR" checkout --detach "$UPSTREAM_REV"

rustup target add wasm32-unknown-unknown
# The pinned upstream commit does not include Cargo.lock. Resolve once, then
# lock wasm-bindgen to the schema version used by this probe and build locked.
cargo update --manifest-path "$SOURCE_DIR/Cargo.toml" \
  -p wasm-bindgen --precise 0.2.130
cargo build --locked --manifest-path "$SOURCE_DIR/Cargo.toml" \
  --target wasm32-unknown-unknown --release --target-dir "$TARGET_DIR"

# wasm-bindgen's Wasm metadata requires an exact CLI schema match.
cargo install wasm-bindgen-cli --version 0.2.130 --locked --force
wasm-bindgen --target web --out-dir "$POC_DIR" --out-name opaque \
  "$TARGET_DIR/wasm32-unknown-unknown/release/opaque.wasm"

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
