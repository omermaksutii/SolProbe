# Scenario Packs

Scenario packs help teams run consistent probes across protocols and chains.

## Included Templates

- `examples/scenarios/reentrancy-probe.template.json`
- `examples/scenarios/oracle-drift.template.json`
- `examples/scenarios/privilege-escalation.template.json`

## Included Pack Manifests

- `examples/packs/core-security.json`
- `examples/packs/counter-basics.json`

Discover packs from API:

```bash
curl http://127.0.0.1:4100/api/v1/packs
```

Run campaign example:

```bash
npm run job:campaign-example
```

## How To Use

1. Copy a template scenario.
2. Replace contract aliases and addresses in runtime `context.contracts`.
3. Choose `txMode`:
- `simulate` for dry-run analysis
- `execute` for real state mutation
4. Run with:
```bash
npm run job:multi-example
```

## Recommended Pack Structure

- `core-behavior`
- `access-control`
- `oracle-integrity`
- `reentrancy-safety`
- `liquidation-boundary`
