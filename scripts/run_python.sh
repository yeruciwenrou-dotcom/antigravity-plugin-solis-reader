#!/usr/bin/env bash
set -euo pipefail

# Cross-environment Python 3.10+ launcher without hardcoded machine paths.
find_python() {
  local cand
  for cand in \
    "${VOICE_READER_PYTHON:-}" \
    "$(command -v python3 2>/dev/null || true)" \
    "/opt/homebrew/bin/python3" \
    "/usr/local/bin/python3" \
    "/Library/Frameworks/Python.framework/Versions/3.13/bin/python3" \
    "/Library/Frameworks/Python.framework/Versions/3.12/bin/python3" \
    "/Library/Frameworks/Python.framework/Versions/3.11/bin/python3" \
    "/usr/bin/python3"
  do
    [ -n "$cand" ] && [ -x "$cand" ] || continue
    if "$cand" -c 'import sys; raise SystemExit(0 if sys.version_info >= (3, 10) else 1)' 2>/dev/null; then
      printf '%s\n' "$cand"
      return 0
    fi
  done
  return 1
}

PY_BIN="$(find_python || true)"
if [ -z "$PY_BIN" ]; then
  echo "solis-reader: Python 3.10+ not found on PATH." >&2
  exit 1
fi
exec "$PY_BIN" -X utf8 "$@"
