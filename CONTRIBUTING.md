# Contributing to Creator OS

Thank you for your interest in contributing to Creator OS!

## Before You Start

- Keep changes focused and minimal.
- Never commit secrets, API keys, `.env` files, SQLite databases (`*.db*`), log files (`*.log`), local machine paths, or real creator account data.
- Use synthetic test fixtures (e.g., `@example_creator`, `17841400000000001`, `example.ngrok-free.dev`).

## Local Setup

1. Clone the repository and run `npm ci`.
2. Copy `.env.example` to `.env` and fill in your local configuration (never commit `.env`).
3. Run `npx prisma generate` and `npm run db:migrate`.
4. Start development with `npm run dev`.

## Verification Checklist

Before opening a pull request, run:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

All automated tests run against an isolated `prisma/test.db` database and must never modify `prisma/dev.db`.

## Pull Request Guidelines

- Explain **what** changed, **why**, and **how** you verified it.
- Do not mix unrelated refactors or formatting-only edits into feature PRs.
- Follow existing TypeScript, React, Prisma, and Tailwind conventions in the codebase.

## License

By contributing to Creator OS, you agree that your contributions will be licensed under the [MIT License](LICENSE).
