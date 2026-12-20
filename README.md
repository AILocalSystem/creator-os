# Creator OS

Creator OS is an open-source, self-hosted Content Operating System for Instagram creators. It connects audience intelligence, comment analysis, content ideation, script creation, editorial planning, and performance analytics in a single local-first Next.js application.

> **Security Notice (Pre-1.0):** Creator OS does **not** yet include built-in multi-user authentication (planned in Stage 9B). Run it locally or behind your own authenticated reverse proxy (e.g., VPN, Cloudflare Access, or HTTP Basic Auth). Do **not** expose an unauthenticated instance directly to the public internet.

## Features

- **Today** — Actionable overview of audience questions, leads, and next steps.
- **Ideas** — Next-content recommendations backed by audience demand, past performance, and content patterns.
- **Studio** — AI-assisted script drafting, section regeneration, publishing assets, and editorial review workflow.
- **Calendar** — Monthly, weekly, and agenda views for editorial planning (publishing on Instagram remains manual).
- **Analytics** — Performance snapshots, baseline comparisons, post classification, and script-to-post linking.
- **Comments** — Searchable comment explorer with creator-comment exclusion and incremental AI analysis.
- **Instagram** — Official Meta OAuth connection, encrypted token storage at rest, and sync history.

## Tech Stack

- **Framework:** Next.js 16 (App Router), React 19, TypeScript
- **UI:** Tailwind CSS v4, shadcn / Base UI, Lucide icons, Geist typography
- **Database:** Prisma ORM with SQLite (WAL mode in production)
- **AI Providers:** Google Gemini (`@google/genai`, default) with Anthropic SDK support
- **CI:** GitHub Actions on standard `ubuntu-latest` runners

## Prerequisites

- **Node.js 24+** and `npm`
- A **Google Gemini API key** (for AI comment analysis, classification, and script generation)
- Optional: a **Meta / Instagram App** configured for Instagram Login OAuth (`instagram_business_basic`, `instagram_business_manage_comments`, `instagram_business_manage_insights`) if connecting a live Instagram Business/Creator account. You can also explore the app using the built-in Demo Dataset without connecting Instagram.

## Local Installation

1. **Clone the repository**

   ```bash
   git clone https://github.com/AILocalSystem/creator-os.git
   cd creator-os
   ```

2. **Install dependencies**

   ```bash
   npm ci
   ```

3. **Configure environment variables**

   Copy `.env.example` to `.env` and fill in your values (never commit `.env`):

   ```bash
   cp .env.example .env
   ```

   Generate a random encryption key for storing OAuth tokens at rest:

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

   Paste the output into `TOKEN_ENCRYPTION_KEY` in `.env`.
   - Optional: for local Instagram OAuth testing through a tunnel (e.g., ngrok), set `APP_BASE_URL` to your HTTPS tunnel URL and set `DEV_ALLOWED_ORIGINS` to the tunnel hostname (development only).

4. **Set up the SQLite database**

   ```bash
   npx prisma generate
   npm run db:migrate
   ```

   Optionally seed demo data:

   ```bash
   npm run db:seed
   ```

5. **Start the development server**

   ```bash
   npm run dev
   ```

   Open [http://localhost:3000](http://localhost:3000).

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Next.js development server |
| `npm run build` | Create a production build |
| `npm run start` | Start the production server |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm test` | Run automated tests against an isolated `prisma/test.db` |
| `npm run db:migrate` | Apply Prisma migrations in development |
| `npm run db:migrate:deploy` | Apply Prisma migrations in production |
| `npm run db:migrate:status` | Check Prisma migration status |
| `npm run db:seed` | Seed the database with demo data |
| `npm run db:analyze` | Run the incremental comment analysis CLI |
| `npm run env:check:prod` | Validate required production environment variables |

## Testing & Data Isolation

- Automated tests (`npm test`) always run against an isolated `prisma/test.db` database and never modify your development database (`prisma/dev.db`).
- Keep `.env`, `*.db`, `*.db-wal`, `*.db-shm`, and local `*.log` files out of version control.

## Contributing

Contributions are welcome! Before opening a pull request:

1. Ensure no secrets, API keys, `.env` files, database files, or personal account identifiers are included.
2. Run `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`.
3. Keep pull requests focused and describe what changed and how it was tested.

## License

Released under the [MIT License](LICENSE). See [SECURITY.md](SECURITY.md) for security policy and [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidelines.
