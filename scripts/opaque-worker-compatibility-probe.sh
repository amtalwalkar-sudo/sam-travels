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

cd "$POC_DIR"
npx --yes wrangler@4 dev --local --ip 127.0.0.1 --port 8791 --config wrangler.toml >"$WRANGLER_LOG" 2>&1 &
WRANGLER_PID=$!
cleanup() {
  kill "$WRANGLER_PID" 2>/dev/null || true
  wait "$WRANGLER_PID" 2>/dev/null || true
  rm -f "$POC_DIR/opaque.js" "$POC_DIR/opaque_bg.wasm" "$POC_DIR/opaque.d.ts"
}
trap cleanup EXIT

for attempt in $(seq 1 60); do
  if [[ "$(curl --silent --output /dev/null --write-out "%{http_code}" http://127.0.0.1:8791/ || true)" != "000" ]]; then
    break
  fi
  if ! kill -0 "$WRANGLER_PID" 2>/dev/null; then
    cat "$WRANGLER_LOG"
    exit 1
  fi
  sleep 1
done

response="$(curl --silent --show-error --fail-with-body \
  -X POST http://127.0.0.1:8791/self-test \
  -H 'Content-Type: application/json' --data '{}')"
printf '%s\n' "$response"
node --input-type=module -e '
const result = JSON.parse(process.argv[1]);
if (!result.ok || result.registration !== "passed" || result.login !== "passed" ||
    result.sessionKeyAgreement !== "passed" || result.stableExportKey !== "passed") {
  throw new Error("OPAQUE Worker compatibility probe did not pass");
}
' "$response"
