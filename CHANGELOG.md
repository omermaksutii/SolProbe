# Changelog

All notable changes to this project will be documented in this file.

## [0.2.0] - 2026-02-12

### Added
- Next.js-based web control center (`apps/web/app`).
- ABI Function Studio with dynamic input generation and function run modes.
- Wallet-connected function execution flow.
- Function API routes: `/api/v1/functions/run`, `/api/v1/functions/decode`.
- API metadata route: `GET /api/v1/meta`.
- GitHub project metadata and community health files:
  - issue templates
  - PR template
  - CODEOWNERS
  - Dependabot config
  - release changelog categories
  - funding file
  - citation metadata

### Changed
- Improved root README and docs for open-source/public onboarding.
- CI workflow now installs dependencies and validates web build.
- Security workflow now installs dependencies with cache.

### Removed
- Roadmap/phase planning docs from `docs/` for cleaner public surface.

## [0.1.0] - 2026-02-10

### Added
- Initial SolProbe architecture and API.
- Multi-chain simulation and audit pipeline.
- Run history, diff, and replay APIs.
- Berachain support.
