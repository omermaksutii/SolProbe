# Contributing to SolProbe

Thanks for contributing.

## Local Setup

```bash
npm install
npm run dev:api
npm run dev:web
```

## Engineering Principles

- Keep chain-specific logic in `packages/chain-adapters`.
- Keep simulation logic deterministic and replayable.
- Keep audit outputs normalized to a stable schema.
- Prefer additive, backward-compatible API changes.

## Pull Request Checklist

1. Add or update tests for behavior changes.
2. Update docs when architecture/workflow/API changes.
3. Include risk notes for security-sensitive changes.
4. Ensure checks pass:
   - `npm run test:api`
   - `npm run ci:check`

## Commit Style

Use conventional commits when possible:

- `feat: ...`
- `fix: ...`
- `docs: ...`
- `refactor: ...`
- `chore: ...`

## Security Reports

Do not open public issues for vulnerabilities.
Follow `SECURITY.md`.
