# CREATOR OS — DEVELOPMENT OPERATING POLICY

## 1. Development Environment

Antigravity 2.0 is the exclusive development environment.

Use:
- Antigravity native AI agents for technical work.
- Antigravity terminal for development and testing.
- Antigravity Browser for browser automation and verification.
- Stitch MCP for UI/UX design.
- Git worktrees for isolated parallel development.

Claude Code is not available and must not be treated as a project dependency.

Do not attempt Claude CLI authentication or Claude model delegation.

## 2. Model Transparency

Before starting a major assignment:
- Report the actual model assigned to the lead agent.
- Report the actual model assigned to each subagent.
- Do not describe a Gemini agent as Claude.
- Prefer the strongest available reasoning configuration for architecture, complex debugging, database changes and security work.
- Use lighter models for straightforward research and repetitive tasks where appropriate.

## 3. Agent Responsibilities

Lead Orchestrator:
- Owns task allocation.
- Defines implementation boundaries.
- Reviews all agent outputs.
- Coordinates integration.
- Resolves conflicts.
- Produces final technical reports.

Implementation Engineer:
- Owns the actual code changes.
- Inspects existing architecture first.
- Implements approved requirements.
- Writes regression tests.
- Reports exact modifications.

Software Architect:
- Reviews system architecture.
- Identifies unnecessary complexity.
- Evaluates integration and database decisions.
- Does not independently expand product scope.

UI/UX Architect:
- Uses Stitch MCP.
- Maintains DESIGN.md.
- Designs screens and workflows.
- Defines loading, empty, success and error states.
- Provides implementation-ready specifications.

QA/Security Engineer:
- Independently reviews implementation.
- Tests account isolation.
- Reviews secrets and token protection.
- Checks migrations and data integrity.
- Runs regression and integration checks.

Browser Agent:
- Tests actual interactive application workflows.
- Captures screenshots and network evidence.
- Stops for manual authentication or approval where required.

## 4. Parallel Execution Rules

- Parallelize independent investigations and design tasks.
- Use isolated Git worktrees for parallel code changes.
- Assign one owner to each overlapping set of files.
- Assign one owner for database schema and migrations.
- Do not run concurrent database migrations.
- Do not run tests against the live development database.
- Require diff review before merging.

## 5. Technical Quality Requirements

Before coding:
1. Inspect existing implementation.
2. Identify reusable functionality.
3. Confirm current behavior.
4. Propose the smallest reasonable change.
5. Identify security and data-integrity implications.

After coding:
1. Run relevant tests.
2. Run typecheck.
3. Run lint.
4. Run production build.
5. Verify database integrity.
6. Review Git diff.
7. Report any incomplete verification.

Never claim successful implementation without evidence.

## 6. Product Discipline

ChatGPT-guided product decisions and the product owner's approval govern:
- Product scope.
- Feature prioritization.
- User journeys.
- Acceptance criteria.
- Business logic.
- UI/UX direction.

The technical agents may challenge and improve proposals, but should not independently expand the roadmap.

Prioritize a working daily-use application over feature count or architectural perfection.

Preserve existing functionality and protect real user data.

Human approval is mandatory before Instagram content is published.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
