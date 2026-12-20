# Security Policy

## Pre-1.0 Deployment Warning

Creator OS does **not** currently include built-in user authentication or multi-tenant access control (planned for Stage 9B).

- Run it locally on `localhost`, **or**
- Place it behind an authenticated reverse proxy (for example: VPN, Cloudflare Access, or HTTP Basic Auth).
- **Do not** expose an unauthenticated Creator OS instance directly to the public internet.

## Supported Versions

Creator OS is under active development on the default branch. Security fixes are applied to the latest revision on `main`.

## Reporting a Vulnerability

Please do **not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities privately via GitHub Security Advisories on the repository:

`https://github.com/AILocalSystem/creator-os/security/advisories/new`

Include:

- A clear description of the vulnerability and potential impact.
- Steps to reproduce or a proof of concept.
- Any affected files, routes, or environment configurations.

Never include real OAuth tokens, API keys, `.env` files, or private account data in a report.

## Secret & Data Handling Rules

- All Instagram OAuth tokens are encrypted at rest using `TOKEN_ENCRYPTION_KEY`.
- `APP_BASE_URL` must use `https://` and must not point to `localhost` in production.
- Local `.env`, `*.db`, `*.db-wal`, `*.db-shm`, and `*.log` files are ignored by Git and must never be committed.
- Automated tests (`npm test`) run exclusively against an isolated `prisma/test.db` database.
