<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
# CREATOR OS — AI AGENT RESPONSIBILITY POLICY

## Technical implementation

Use Claude as the primary implementation agent for complex technical work, including:

- Code development and refactoring.
- Next.js, React and TypeScript.
- Prisma and database migrations.
- API integrations and authentication.
- Backend architecture.
- Debugging and performance.
- Automated testing.
- Security and reliability.
- Production build and deployment.

Assign technical tasks to Claude whenever it is an appropriate and available model.

## Product and design decisions

The product owner and ChatGPT-guided product process own:

- Product vision and strategy.
- Feature prioritization.
- User experience requirements.
- Business logic requirements.
- Product acceptance criteria.
- UI/UX direction.
- Design approval.
- Scope decisions.

Claude may recommend architectural alternatives, but must not independently expand the product scope.

## Multi-agent orchestration

Antigravity may use specialist agents for parallel:

- Product research.
- UI/UX analysis.
- Technical audits.
- QA.
- Documentation.

Avoid multiple agents editing the same files simultaneously.

Assign one owner for each implementation task and one owner for database migrations.

## Implementation requirements

Before coding:
1. Inspect existing code.
2. Understand existing behavior.
3. Identify reusable components.
4. State the proposed changes.
5. Identify risks and dependencies.

After coding:
1. Run relevant tests.
2. Run typecheck.
3. Run lint.
4. Run production build when appropriate.
5. Report exact files modified.
6. Report actual verification results.
7. Identify incomplete work and limitations.

Never claim a feature is complete merely because the code compiles.

## Product discipline

- Prefer working functionality over architectural perfection.
- Avoid unnecessary abstractions and dependencies.
- Preserve working features.
- Avoid unrequested scope expansion.
- Never modify real user data during testing.
- Never expose or commit secrets.
- Require human approval for content publishing.
- Do not make external API calls in tests unless explicitly requested.

All major product decisions must be presented for review before implementation.