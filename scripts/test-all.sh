#!/bin/zsh
set -euo pipefail

ROOT_DIR=$(cd "$(dirname "$0")/.." && pwd)

cleanup_roots=(
  "$ROOT_DIR/packages"
  "$ROOT_DIR/apps"
  "$ROOT_DIR/tests"
  "$ROOT_DIR/config"
  "$ROOT_DIR/docs"
  "$ROOT_DIR/org"
)

for cleanup_root in "${cleanup_roots[@]}"; do
  if [[ -d "$cleanup_root" ]]; then
    find "$cleanup_root" \
      \( -name node_modules -o -name .venv -o -name vendor -o -name .git -o -name .agentic \) -prune \
      -o -name '._*' -type f -delete >/dev/null 2>&1 || true
  fi
done

ts_tests=("${(@f)$(rg --files "$ROOT_DIR/packages" "$ROOT_DIR/apps" "$ROOT_DIR/tests" \
  -g '*.test.ts' \
  -g '*.test.tsx' \
  -g '!**/._*' \
  -g '!**/node_modules/**' \
  -g '!**/.venv/**' \
  | sort)}")

if (( ${#ts_tests[@]} > 0 )); then
  bun test "${ts_tests[@]}"
fi

(
  cd "$ROOT_DIR/services/oasis-bridge"
  PYTHONPATH=src python3.11 -m unittest tests.test_server
)

(
  cd "$ROOT_DIR/services/mirofish-bridge"
  PYTHONPATH=src python3.11 -m unittest tests.test_server
)
