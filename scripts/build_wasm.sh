#!/usr/bin/env bash
set -euo pipefail

mkdir -p web
blood build brickout_wasm --target wasm32 --emit cdylib -o web/brickout.wasm
echo "Built web/brickout.wasm ($(wc -c < web/brickout.wasm) bytes)"
