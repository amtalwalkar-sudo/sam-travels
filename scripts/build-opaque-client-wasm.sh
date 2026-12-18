#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ "$#" -lt 1 ]]; then
  echo "Usage: build-opaque-client-wasm.sh <destination-directory> [additional-destination ...]" >&2
  exit 2
fi
DESTINATIONS=("$@")
SOURCE_DIR="${RUNNER_TEMP:-/tmp}/serenity-opaque-source"
TARGET_DIR="${RUNNER_TEMP:-/tmp}/serenity-opaque-target"
BINDINGS_DIR="${RUNNER_TEMP:-/tmp}/serenity-opaque-bindings"
UPSTREAM_REV="e7b7664bcd0ad80453a4fa256b08f7f67791f949"

rm -rf "$SOURCE_DIR" "$TARGET_DIR" "$BINDINGS_DIR"
trap 'rm -rf "$SOURCE_DIR" "$TARGET_DIR" "$BINDINGS_DIR"' EXIT

git clone --filter=blob:none https://github.com/serenity-kit/opaque.git "$SOURCE_DIR"
git -C "$SOURCE_DIR" checkout --detach "$UPSTREAM_REV"

rustup target add wasm32-unknown-unknown
cargo update --manifest-path "$SOURCE_DIR/Cargo.toml" -p wasm-bindgen --precise 0.2.130
cargo build --locked --manifest-path "$SOURCE_DIR/Cargo.toml" \
  --target wasm32-unknown-unknown --release --target-dir "$TARGET_DIR"
cargo install wasm-bindgen-cli --version 0.2.130 --locked --force

mkdir -p "$BINDINGS_DIR"
wasm-bindgen --target web --out-dir "$BINDINGS_DIR" --out-name opaque \
  "$TARGET_DIR/wasm32-unknown-unknown/release/opaque.wasm"
for DESTINATION in "${DESTINATIONS[@]}"; do
  if [[ "$DESTINATION" = /* ]]; then
    OUTPUT_DIR="$DESTINATION"
  else
    OUTPUT_DIR="$ROOT/$DESTINATION"
  fi
  mkdir -p "$OUTPUT_DIR"
  cp "$BINDINGS_DIR/opaque.js" "$BINDINGS_DIR/opaque_bg.wasm" "$OUTPUT_DIR/"
done
