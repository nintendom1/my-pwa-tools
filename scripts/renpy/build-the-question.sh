#!/usr/bin/env bash
# Headless web builds of RenPy's bundled sample, The Question, from a scratch copy (the SDK stays untouched).
# Usage: RENPY_SDK=/path/to/renpy-8.6.2-sdk scripts/renpy/build-the-question.sh [outDir]
# Output (never committed, outside the repo): <outDir>/question-control (default rules) and
# <outDir>/question-inzip (every asset inside game.zip, the single file to import).
set -euo pipefail
: "${RENPY_SDK:?set RENPY_SDK to the RenPy 8.6.2 SDK folder}"
out="${1:-${RENPY_BUILD_DIR:-${TMPDIR:-/tmp}/renpy-spike}}"
out="${out%/}"
rm -rf "$out/question-control" "$out/question-inzip" "$out/work-question"
mkdir -p "$out/work-question"

build() { # name, rules-or-empty
  local proj="$out/work-question/$1"
  cp -R "$RENPY_SDK/the_question" "$proj"
  rm -rf "$proj/game/cache" "$proj/game/saves" "$proj/log.txt"
  if [ -n "$2" ]; then printf '%s\n' "$2" > "$proj/progressive_download.txt"; fi
  "$RENPY_SDK/renpy.sh" "$RENPY_SDK/launcher" web_build "$proj" --destination "$out/$1" 2>&1 | tr '\r' '\n' | grep -v -E 'of [0-9]+$' || true
  test -f "$out/$1/game.zip" || { echo "build $1 produced no game.zip" >&2; exit 1; }
}
build question-control ""
build question-inzip $'- image game/**\n- music game/**\n- voice game/**'
ls -l "$out/question-control/game.zip" "$out/question-inzip/game.zip"
echo "$out/question-inzip/game.zip"
