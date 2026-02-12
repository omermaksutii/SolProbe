#!/usr/bin/env bash
set -euo pipefail

echo "[solprobe] Running baseline CI checks"

if [[ -f package.json ]]; then
  echo "[solprobe] package.json found"
else
  echo "[solprobe] package.json missing" >&2
  exit 1
fi

if [[ -f contracts/foundry.toml ]]; then
  echo "[solprobe] foundry.toml found"
else
  echo "[solprobe] foundry.toml missing" >&2
  exit 1
fi

echo "[solprobe] running TypeScript type-check"
npx tsc --noEmit

echo "[solprobe] running API integration tests"
npm run test:api

if [[ -n "${SOLPROBE_BASELINE_RUN_ID:-}" && -n "${SOLPROBE_CANDIDATE_RUN_ID:-}" ]]; then
  echo "[solprobe] evaluating risk delta gate"
  bash scripts/check-risk-delta.sh "$SOLPROBE_BASELINE_RUN_ID" "$SOLPROBE_CANDIDATE_RUN_ID"
fi

echo "[solprobe] CI baseline complete"
