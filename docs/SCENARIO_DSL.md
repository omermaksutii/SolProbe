# Scenario DSL (MVP)

SolProbe scenarios should be serializable and replayable.

## Scenario Example

```json
{
  "id": "deposit-then-redeem",
  "version": "1.0.0",
  "description": "User deposits and redeems to validate share accounting",
  "steps": [
    {
      "type": "tx",
      "label": "deposit",
      "contract": "Vault",
      "function": "deposit",
      "txMode": "simulate",
      "args": ["1000000000000000000", "0xUserAddress"],
      "from": "0xUserAddress"
    },
    {
      "type": "call",
      "label": "balance-check",
      "contract": "Vault",
      "function": "balanceOf",
      "args": ["0xUserAddress"]
    },
    {
      "type": "expect",
      "label": "balance-positive",
      "expect": {
        "op": ">",
        "value": "0"
      }
    },
    {
      "type": "tx",
      "label": "redeem",
      "contract": "Vault",
      "function": "redeem",
      "args": ["500000000000000000", "0xUserAddress", "0xUserAddress"],
      "from": "0xUserAddress"
    }
  ]
}
```

## Contract Context (Required at Runtime)

Scenarios reference contract aliases (for example `Vault`).  
At runtime, API input must provide `context.contracts`:

```json
{
  "context": {
    "txMode": "simulate",
    "contracts": {
      "Vault": {
        "address": "0x1234...abcd",
        "abi": [
          { "type": "function", "name": "deposit", "inputs": [], "outputs": [] }
        ]
      }
    }
  }
}
```

## Step Types

- `call`: read-only call
- `tx`: transaction step with two modes:
`simulate`: dry-run via RPC call + estimateGas
`execute`: real signed/on-node transaction and receipt wait
- `expect`: assertion against latest output or `expect.source` label
- `advanceTime`: warp block timestamp for lifecycle testing (`evm_increaseTime` + `evm_mine` on compatible chains)

## Design Rules

- Every step should be deterministic on the same fork state.
- Every result must include full metadata (chain, block, gas, status).
- Assertions should support operators: `=`, `!=`, `>`, `>=`, `<`, `<=`.
- Scenario version is required and must follow `x.y.z` (semver).
