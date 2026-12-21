#!/usr/bin/env bash
# Headless web builds of the fixture novel with a local RenPy SDK.
# Usage: RENPY_SDK=/path/to/renpy-8.6.2-sdk scripts/renpy/build-fixture.sh [outDir]
# Writes two exports under outDir (default $RENPY_BUILD_DIR or <tmp>/renpy-spike), outside the repo:
#   control/  default progressive-download rules (images and audio fetched on demand from game/)
#   inzip/    every asset inside game.zip (what an imported single archive must look like)
# The launcher writes files into the project it builds, so each build uses a scratch copy.
set -euo pipefail
: "${RENPY_SDK:?set RENPY_SDK to the RenPy 8.6.2 SDK folder}"
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
out="${1:-${RENPY_BUILD_DIR:-${TMPDIR:-/tmp}/renpy-spike}}"
out="${out%/}"

node "$here/make-fixture-assets.mjs"
rm -rf "$out/control" "$out/inzip" "$out/work"
mkdir -p "$out/work"

build() { # name, rules-file-or-empty
  local name="$1" rules="$2" proj="$out/work/$1"
  cp -R "$repo/fixtures/renpy/hello-novel" "$proj"
  if [ -n "$rules" ]; then printf '%s\n' "$rules" > "$proj/progressive_download.txt"; fi
  # The launcher base-dir argument is required: `renpy.sh <sdk>/launcher web_build ...`.
  "$RENPY_SDK/renpy.sh" "$RENPY_SDK/launcher" web_build "$proj" --destination "$out/$name" 2>&1 | tr '\r' '\n' | grep -v -E 'of [0-9]+$' || true
  test -f "$out/$name/game.zip" && test -f "$out/$name/renpy.wasm" || { echo "build $name produced no game.zip/renpy.wasm" >&2; exit 1; }
}

build control ""
build inzip $'- image game/**\n- music game/**\n- voice game/**'
echo "--- control"; ls -l "$out/control"
echo "--- inzip";   ls -l "$out/inzip/game.zip"
echo "$out"
