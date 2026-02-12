# SolProbe Architecture

SolProbe is composed of three engines coordinated by an API layer and exposed through a Next.js UI.

## Engine Model

1. `Test Engine`
- deterministic function/scenario execution against configured chains

2. `Simulation Engine`
- scenario step execution (`call`, `tx`, `expect`, `advanceTime`)
- modes: `simulate`, `execute`, and fork-based workflows

3. `Audit Engine`
- security tool orchestration (Slither + Foundry profiles)
- normalized findings and risk score output

## Components

### Chain Adapter Layer (`packages/chain-adapters`)

Responsibilities:
- chain profile registry
- RPC-backed EVM calls and transactions
- simulate/execute tx support
- fork-compatible behavior via API orchestration

### Simulation Core (`packages/simulation-core`)

Responsibilities:
- scenario DSL validation
- ABI-aware calldata generation
- step execution and expectation evaluation
- deterministic report generation per chain

### Audit Core (`packages/audit-core`)

Responsibilities:
- run security tooling
- normalize findings to one schema
- compute risk score and severity summaries

### API Orchestrator (`apps/api`)

Responsibilities:
- expose introspection, function-run, job, campaign, and history routes
- coordinate multi-chain execution and audit aggregation
- persist runs and expose replay/diff/risk-delta APIs
- manage fork session lifecycle for forked jobs

### Web Console (`apps/web`, Next.js)

Responsibilities:
- ABI Function Studio (analyze, generate, run)
- multi-chain and campaign execution UI
- wallet-connected read/write execution
- run history, diff, replay, and report visualization

## Execution Flows

### Function flow

1. User submits ABI + function selection.
2. API prepares calldata and execution context.
3. Function runs in selected mode (`simulate`, `execute`, `fork`, or wallet-assisted).
4. Optional audit block is attached.
5. UI renders normalized output.

### Multi-chain scenario flow

1. User submits scenario + chain keys.
2. API resolves chain profiles/adapters.
3. Simulation executes scenario per chain.
4. API computes comparison metrics (gas + failures).
5. Audit pipeline runs and scores findings.
6. Run is persisted and exposed for replay/diff/risk checks.
