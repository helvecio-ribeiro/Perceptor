#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VENV_PY="$ROOT_DIR/python/.venv/bin/python"

if [[ ! -x "$VENV_PY" ]]; then
  echo "[python-venv-wrapper] Missing venv at $VENV_PY"
  echo "Create it with: python3 -m venv python/.venv"
  exit 1
fi

if [[ $# -ge 1 && "$1" != /* && "$1" != .* ]]; then
  exec "$VENV_PY" "$ROOT_DIR/python/$1" "${@:2}"
else
  exec "$VENV_PY" "$@"
fi
