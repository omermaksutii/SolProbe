# SolProbe API

Base URL (default): `http://127.0.0.1:4100`

## Health

- `GET /health`

Response:

```json
{
  "ok": true,
  "service": "solprobe-api",
  "time": "2026-02-10T00:00:00.000Z"
}
```

## Discovery

- `GET /api/v1/meta`
- `GET /api/v1/chains`
- `GET /api/v1/packs`

### `GET /api/v1/meta`

Returns API version, capability list, and docs links.

## Introspection and Scenario Generation

- `POST /api/v1/introspect/abi`
- `POST /api/v1/introspect/solidity`
- `POST /api/v1/scenarios/smoke`

Use these routes to:
- upload ABI or Solidity source
- detect functions and signatures
- generate all-function smoke scenarios

### ABI input compatibility

Accepted payload shapes:
- raw ABI array
- object with `abi` array
- Hardhat artifact object (`contractName`, `abi`, `bytecode`, ...)
- wrapped object containing `abi.abi` or `output.abi`

## Function Lab Routes

- `POST /api/v1/functions/run`
- `POST /api/v1/functions/decode`

### `POST /api/v1/functions/run`

Run modes:
- `prepare`
- `backend-simulate`
- `backend-execute`
- `backend-fork`

Minimal example:

```json
{
  "runMode": "backend-simulate",
  "chainKey": "berachain",
  "contractAddress": "0x2222222222222222222222222222222222222222",
  "abi": {
    "contractName": "Vault",
    "abi": []
  },
  "functionIdentifier": "deposit(uint256)",
  "args": ["1000000000000000000"],
  "sender": "0x1111111111111111111111111111111111111111",
  "includeAudit": false
}
```

Notes:
- Use full signatures for overloaded functions (`setValue(bool)`).
- Response includes encoded calldata, generated one-step scenario/context, and optional run result.

### `POST /api/v1/functions/decode`

Decode `eth_call` return data for a selected function.

## Job Routes

- `POST /api/v1/jobs` (single chain)
- `POST /api/v1/jobs/multi-chain` (normalized multi-chain report)
- `POST /api/v1/jobs/forked` (ephemeral Anvil fork)
- `POST /api/v1/campaigns/run` (multi-scenario campaign)

## Run History Routes

- `GET /api/v1/runs?limit=25`
- `GET /api/v1/runs/:id`
- `GET /api/v1/runs/:id/diff/:otherId`
- `GET /api/v1/runs/:id/risk`
- `GET /api/v1/runs/:id/risk-delta/:otherId`
- `POST /api/v1/runs/:id/replay`

## Report Shapes (high-level)

### Multi-chain report

Contains:
- `summary` (`requestedChains`, `passedChains`, `failedChains`)
- `comparison` (gas totals + failing step map)
- `chains[]` (per-chain execution reports)
- `audit` (score, risk, tools, findings)

### Campaign report

Contains:
- `summary` (requested/passed/failed scenarios and chains)
- `scenarios[]` (each scenario includes a multi-chain report)
- `chainFailureHeatmap`
- `gateResults` (pass/fail + reasons)
- aggregate `audit`

## CLI Helpers

```bash
npm run job:example
npm run job:multi-example
npm run job:campaign-example
npm run job:replay -- <run-id>
npm run risk:delta -- <baseline-run-id> <candidate-run-id>
```

## CI Gate

```bash
bash scripts/check-risk-delta.sh <baseline-run-id> <candidate-run-id>
```

`scripts/ci-check.sh` runs risk-delta checks automatically when both:
- `SOLPROBE_BASELINE_RUN_ID`
- `SOLPROBE_CANDIDATE_RUN_ID`

are set.
