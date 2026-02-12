#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

export PATH="$HOME/.foundry/bin:$HOME/Library/Python/3.9/bin:$HOME/.local/bin:$PATH"

if ! command -v anvil >/dev/null 2>&1; then
  echo "[solprobe] anvil not found. Install Foundry first." >&2
  exit 1
fi

if ! command -v forge >/dev/null 2>&1; then
  echo "[solprobe] forge not found. Install Foundry first." >&2
  exit 1
fi

TMP_DIR="$ROOT/.solprobe-tmp"
mkdir -p "$TMP_DIR"

ANVIL_HOST="127.0.0.1"
ANVIL_PORT="8545"
ANVIL_RPC_URL="http://${ANVIL_HOST}:${ANVIL_PORT}"

DEFAULT_PK="${SOLPROBE_PRIVATE_KEY:-0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80}"
DEFAULT_SENDER="${SOLPROBE_SENDER:-0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266}"

cleanup() {
  if [[ -n "${ANVIL_PID:-}" ]]; then
    kill "$ANVIL_PID" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

echo "[solprobe] starting anvil on ${ANVIL_RPC_URL}"
anvil --host "$ANVIL_HOST" --port "$ANVIL_PORT" --chain-id 31337 >/tmp/solprobe-anvil.log 2>&1 &
ANVIL_PID=$!

for _ in {1..30}; do
  if cast block-number --rpc-url "$ANVIL_RPC_URL" >/dev/null 2>&1; then
    break
  fi
  sleep 0.3
done

if ! cast block-number --rpc-url "$ANVIL_RPC_URL" >/dev/null 2>&1; then
  echo "[solprobe] anvil did not start correctly" >&2
  exit 1
fi

echo "[solprobe] deploying Counter contract"
DEPLOY_OUTPUT="$(forge create src/Counter.sol:Counter --root contracts --rpc-url "$ANVIL_RPC_URL" --private-key "$DEFAULT_PK" --broadcast)"
CONTRACT_ADDRESS="$(echo "$DEPLOY_OUTPUT" | rg "Deployed to:" | awk '{print $3}')"

if [[ -z "$CONTRACT_ADDRESS" ]]; then
  echo "[solprobe] failed to parse deployed address" >&2
  echo "$DEPLOY_OUTPUT" >&2
  exit 1
fi

echo "[solprobe] deployed Counter at ${CONTRACT_ADDRESS}"

JOB_FILE="$TMP_DIR/local-stateful-job.json"
cat > "$JOB_FILE" <<JSON
{
  "chainKey": "anvil",
  "scenario": {
    "id": "counter-stateful-local",
    "version": "1.0.0",
    "description": "Execute stateful increment tx and verify storage mutation",
    "steps": [
      {
        "type": "tx",
        "label": "increment-execute",
        "contract": "Counter",
        "function": "increment",
        "args": [],
        "from": "${DEFAULT_SENDER}",
        "txMode": "execute"
      },
      {
        "type": "call",
        "label": "read-number",
        "contract": "Counter",
        "function": "number",
        "args": []
      },
      {
        "type": "expect",
        "label": "number-must-be-1",
        "expect": {
          "op": "=",
          "value": "1"
        }
      }
    ]
  },
  "context": {
    "defaultSender": "${DEFAULT_SENDER}",
    "txMode": "execute",
    "contracts": {
      "Counter": {
        "address": "${CONTRACT_ADDRESS}",
        "abi": [
          {
            "inputs": [],
            "name": "increment",
            "outputs": [],
            "stateMutability": "nonpayable",
            "type": "function"
          },
          {
            "inputs": [],
            "name": "number",
            "outputs": [
              {
                "internalType": "uint256",
                "name": "",
                "type": "uint256"
              }
            ],
            "stateMutability": "view",
            "type": "function"
          }
        ]
      }
    }
  },
  "audit": {
    "contractsRoot": "contracts"
  }
}
JSON

echo "[solprobe] running stateful simulation job"
SOLPROBE_PRIVATE_KEY="$DEFAULT_PK" ANVIL_RPC_URL="$ANVIL_RPC_URL" \
  node --import tsx apps/api/src/run-example.ts "$JOB_FILE"

echo "[solprobe] local stateful simulation completed"
