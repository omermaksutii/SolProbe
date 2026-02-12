#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 2 ]]; then
  echo "usage: bash scripts/check-risk-delta.sh <baseline-run-id> <candidate-run-id>" >&2
  exit 1
fi

BASELINE_RUN_ID="$1"
CANDIDATE_RUN_ID="$2"

echo "[solprobe] checking machine-readable risk delta"
npm run risk:delta -- "$BASELINE_RUN_ID" "$CANDIDATE_RUN_ID"

echo "[solprobe] risk gate passed"
