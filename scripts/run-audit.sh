#!/usr/bin/env bash
set -euo pipefail

echo "[solprobe] Starting local audit pipeline"

CONTRACTS_ROOT="${1:-contracts}"
export PATH="$HOME/.foundry/bin:$HOME/Library/Python/3.9/bin:$HOME/.local/bin:$PATH"
export VIRTUAL_ENV="${SOLPROBE_VENV_HOME:-$PWD/.solprobe-python}"
mkdir -p "$VIRTUAL_ENV"

if command -v slither >/dev/null 2>&1; then
  echo "[solprobe] Running Slither"
  slither "$CONTRACTS_ROOT" --json - >/tmp/solprobe-slither.json || true
else
  echo "[solprobe] Slither not installed, skipping static analysis"
fi

if command -v forge >/dev/null 2>&1; then
  echo "[solprobe] Running Foundry tests"
  forge test --root "$CONTRACTS_ROOT" --offline

  if rg -n "function\\s+invariant_" "$CONTRACTS_ROOT/test" >/dev/null 2>&1; then
    echo "[solprobe] Running Foundry invariant profile"
    forge test --root "$CONTRACTS_ROOT" --offline --match-test "^invariant_"
  else
    echo "[solprobe] No invariant tests detected, skipping invariant profile"
  fi

  if rg -n "function\\s+testFuzz_" "$CONTRACTS_ROOT/test" >/dev/null 2>&1; then
    echo "[solprobe] Running Foundry fuzz profile"
    forge test --root "$CONTRACTS_ROOT" --offline --match-test "^testFuzz_"
  else
    echo "[solprobe] No dedicated testFuzz_ tests detected, skipping fuzz profile"
  fi
else
  echo "[solprobe] Foundry not installed, skipping forge tests"
fi

echo "[solprobe] Audit pipeline finished"
