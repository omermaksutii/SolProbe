# SolProbe Web (Next.js)

Frontend control center for SolProbe.

## Run

```bash
npm run dev:api
npm run dev:web
```

Open `http://127.0.0.1:4200`.

Optional port override:

```bash
SOLPROBE_WEB_PORT=4300 npm run dev:web
```

## What It Covers

- Multi-chain probe execution (`/api/v1/jobs/multi-chain`)
- Campaign execution (`/api/v1/campaigns/run`)
- ABI Function Studio:
  - upload/paste ABI or Solidity
  - function auto-detection
  - dynamic input generation
  - run modes: `simulate`, `execute`, `fork`, `wallet`
- Run history + replay + diff
- Scenario pack discovery

## Build

```bash
npm run build --workspace @solprobe/web
```
