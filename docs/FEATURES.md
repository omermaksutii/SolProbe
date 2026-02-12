# Feature Set

## Core Capabilities

1. Multi-Chain Comparison
- Run one scenario across multiple chains and receive normalized outputs.

2. Transaction Execution Modes
- `simulate` for dry-run behavior analysis.
- `execute` for real state mutation.

3. Berachain Support
- Berachain mainnet and Bartio profiles included.

4. ABI Function Studio
- Upload ABI/Solidity, auto-detect functions, auto-generate argument inputs, and execute per-function runs.

5. Function Run API
- `POST /api/v1/functions/run` (`prepare`, `backend-simulate`, `backend-execute`, `backend-fork`).
- `POST /api/v1/functions/decode` for call-return decoding.

6. Local Stateful Simulation Workflow
- One command starts Anvil, deploys sample contract, executes stateful scenario, and prints report.

7. Audit Core Integration
- Slither + Foundry findings normalized into one report with risk score.

8. Run Intelligence
- Persisted run history with replay and run-to-run diff/risk APIs.

9. Forked Simulation
- Ephemeral Anvil fork jobs with source RPC and block pinning.

10. Scenario Packs
- Pack manifests discoverable from API.

11. Security Campaign Engine
- Multi-scenario exploit campaign execution with gate-based pass/fail logic.

12. API Metadata Endpoint
- `GET /api/v1/meta` exposes service version and capability list.
