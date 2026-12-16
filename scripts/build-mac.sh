#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../apps/desktop"
export MACOSX_DEPLOYMENT_TARGET=13.0
npm ci --no-audit --no-fund
npm test
python3 ../../scripts/prepare-engine.py "$(uname -m)"
cargo test --release --manifest-path src-tauri/Cargo.toml
rustup target add aarch64-apple-darwin x86_64-apple-darwin
for arch in aarch64-apple-darwin x86_64-apple-darwin; do
  if [[ "$arch" == aarch64* ]]; then cpu=arm64; else cpu=x86_64; fi
  python3 ../../scripts/prepare-engine.py "$cpu"
  npm run desktop -- build --target "$arch" --bundles dmg
  shasum -a 256 "src-tauri/target/$arch/bundle/dmg/"*.dmg
done
