# Creator OS — Design System & UI/UX Architecture (`DESIGN.md`)

> **Version:** 1.0 (Phase 1 Baseline + Content Studio v1 Blueprint)  
> **Source of Truth:** Extracted directly from `src/app/globals.css`, `src/app/layout.tsx`, `components.json` (`shadcn/ui` `base-nova` on `@base-ui/react`), and implemented pages/components.  
> **Design Philosophy:** **Monochrome Editorial Intelligence** — quiet, high-contrast neutral surfaces that let real audience evidence, deterministic component scores, and human-in-the-loop decisions stand out without noisy SaaS chrome.

---

## 1. Core UX Principles

1. **Evidence-First AI (Never One Opaque Number):**
   - Every score (`Lead.score`, `AudienceDemand.demandScore`, `ContentOpportunity.totalScore`) MUST show its deterministic breakdown factors (`scoreFactors`, component badges like `comments`, `unique people`, `source posts`, `recency`, `business relevance`) and verbatim supporting comments.
   - AI-synthesized output MUST visually separate **"What the audience evidence shows"** (muted evidence container + representative quotes) from **"Creator OS suggests — angle & hook"** (left-bordered suggestion block labeled *"creative, not an audience quote"*).
2. **Human-in-the-Loop Safety (No Silent Auto-Actions):**
   - Reply drafts are explicitly labeled *"Draft (not sent — copy & send yourself)"*.
   - Publishing (Planned Content Studio v1) requires an explicit pre-publish review checklist and manual approval gate — Creator OS never auto-publishes.
   - Gemini synthesis calls (`Recommended Next Videos`) and incremental batch comment analysis are **explicitly triggered on demand**, never fired automatically on page load.
3. **Strict Account & Dataset Isolation:**
   - Real connected Instagram accounts and mock/demo datasets never mix in Audience Demand or Next Video Recommendations. Every demand/recommendation group is scoped to a single `@username` with an explicit **Real Account** vs. **Demo / Mock** indicator.
4. **Honest Status Separation (Implemented vs. Planned):**
   - Implemented Phase 1 features appear with solid controls and live data bindings.
   - Planned capabilities (`Content Studio v1`, `Future`) MUST carry clear `Planned — Content Studio v1` or `Planned — Future` badges and muted/dashed affordances so creators never mistake blueprint workflows for active features.

---

## 2. Capability Matrix: Implemented (Phase 1) vs. Planned

| Area | Implemented in Phase 1 (Live in Codebase) | Planned (Content Studio v1 / Future) |
| :--- | :--- | :--- |
| **Navigation (`src/components/nav.tsx`)** | Fixed `w-56` sidebar (`Today`, `Dashboard`, `Content`, `Comments`, `Leads`, `Opportunities`, `Accounts`) | Unified IA (`Today`, `Audience Intelligence`, `Opportunities`, `Content Studio [Planned]`, `Comments`, `Content Library`, `Accounts`), mobile slide-over drawer, Notification bell & tray |
| **Today / Action Center (`/today`)** | Business Leads (`LeadCard` with confidence %, score, `Open`, `Generate Reply` template draft, `Mark Contacted`, `Dismiss`), Community Signals (`@username`, `state`, interaction/post/week counts), Content Opportunities (`totalScore`, platforms, top comments), Attention Queue (`requiresHumanReview`, `NEGATIVE_FEEDBACK`, `TECHNICAL_CORRECTION`, AI `SystemLog` errors) | In-app `Notifications` tray (`Notification` model with priority & read/unread state), inline quick-trigger for **Analyze New Comments**, AI-assisted reply drafting beyond templates |
| **Audience Intelligence (`/leads` + Community)** | Read-only `Leads` table (`score`, `intent`, `stage`, `status`, `source comment`, `content`, `scoreFactors`) & Community cards on `/today` | Unified `Audience Intelligence` workspace combining Leads CRM table + Community Members state view (`returning_engager`, `meaningful_contributor`, `superfan`, `expert_or_peer`, `potential_collaborator`), inline CRM `status` dropdown & `notes` editor |
| **Incremental Comment Analysis** | CLI pipeline (`npm run db:analyze [limit] [account]`) with `inputHash` skip-unchanged, creator-authored exclusion, `QuotaExceededError` stop, `SystemLog` error recording | In-app **Analyze New Comments** modal/drawer triggered from `Accounts` or `Today`: configurable batch size (`10 / 25 / 50 / All`), skip-unchanged & creator-excluded counters, live progress bar, retry/failure summary, Gemini quota-exhausted state |
| **Audience Demand (`/opportunities`)** | Per-account deterministic `AudienceDemandCard` (`demandScore`, comments, unique people, source posts, recency, business relevance, intent breakdown chips, representative comments) + legacy `ContentOpportunity` cards | Real vs. Demo account isolation badge, one-click filter into `Comments Explorer` by demand topic, trend delta over time |
| **Recommended Next Videos (`/opportunities`)** | `RecommendationsPanel` with on-demand `Generate recommendations` button, single Gemini synthesis call per account, distinct evidence vs. suggestion blocks, `insufficient_demand_signal` / `quota_exceeded` / `invalid_output` handling | **"Save as Content Draft"** action button creating a `MasterContent` record (`status: "idea"`) and linking source `AudienceDemand` evidence |
| **Content Library (`/content`)** | Read-only synced `Content` table (`platform`, `contentType`, `title`, `publishedAt`, comment count) | Linked `MasterContent` status badges & cross-platform rollups |
| **Content Studio (`/studio`)** | *Not implemented yet* (`MasterContent` schema exists in `prisma/schema.prisma`) | **Content Studio v1**: Kanban/pipeline view (`idea → research → scripted → recording → editing → ready → scheduled → published`), **Reel Script Editor** (`hook`, `coreIdea`, `cta`, `script`, `topic`, `contentPillar` alongside Audience Demand evidence), **Content Calendar** (weekly/monthly), **Publishing Approval** (pre-publish checklist + manual approval gate) |
| **Accounts (`/accounts`)** | Instagram OAuth connect, `InstagramAccountCard` (`@username`, `accountType`, `platformAccountId`, `status`), `Sync Instagram` (`syncInstagramContent` + `syncInstagramComments`), `Disconnect`, explicit `auth_failed` / `rate_limited` / `error` banners | Direct **"Analyze New Comments"** CTA per connected account, multi-platform OAuth (`YouTube`, `LinkedIn`) |

---

## 3. Design Tokens

### 3.1 Color Palette (OKLCH + Hex Equivalents)

Creator OS uses Tailwind CSS v4 CSS variables (`src/app/globals.css`) built on `shadcn/ui` Neutral tokens.

#### Light Mode (`:root` — Default Workspace)
| Token | OKLCH | Hex Approx | Usage |
| :--- | :--- | :--- | :--- |
| `--background` | `oklch(1 0 0)` | `#FFFFFF` | Page canvas |
| `--foreground` | `oklch(0.145 0 0)` | `#0A0A0A` | Primary headings, body text, strong metrics |
| `--card` | `oklch(1 0 0)` | `#FFFFFF` | Card surface (`ring-1 ring-foreground/10`) |
| `--card-foreground` | `oklch(0.145 0 0)` | `#0A0A0A` | Card text |
| `--sidebar` | `oklch(0.985 0 0)` | `#FAFAFA` | Left navigation rail surface |
| `--primary` | `oklch(0.205 0 0)` | `#171717` | Primary buttons, active badges |
| `--primary-foreground` | `oklch(0.985 0 0)` | `#FAFAFA` | Text on primary fill |
| `--secondary` / `--muted` / `--accent` | `oklch(0.97 0 0)` | `#F5F5F5` | Evidence blocks, secondary badges, active nav pill, hover states |
| `--muted-foreground` | `oklch(0.556 0 0)` | `#737373` | Metadata, labels, timestamps, helper copy |
| `--border` / `--input` | `oklch(0.922 0 0)` | `#E5E5E5` | Hairline dividers, table borders, outline buttons |
| `--ring` | `oklch(0.708 0 0)` | `#A3A3A3` | Focus ring (`ring-3 ring-ring/50`) |
| `--destructive` | `oklch(0.577 0.245 27.325)` | `#DC2626` | Errors, `requiresHumanReview`, `NEGATIVE_FEEDBACK`, quota warnings |

#### Dark Mode (`.dark`)
| Token | OKLCH | Hex Approx | Usage |
| :--- | :--- | :--- | :--- |
| `--background` | `oklch(0.145 0 0)` | `#0A0A0A` | Dark page canvas |
| `--card` / `--sidebar` | `oklch(0.205 0 0)` | `#171717` | Dark elevated card & sidebar |
| `--primary` | `oklch(0.922 0 0)` | `#E5E5E5` | High-contrast primary button |
| `--sidebar-primary` | `oklch(0.488 0.243 264.376)` | `#4F46E5` | Active focus accent in dark sidebar |
| `--secondary` / `--muted` | `oklch(0.269 0 0)` | `#262626` | Dark evidence surface & pills |
| `--muted-foreground` | `oklch(0.708 0 0)` | `#A3A3A3` | Secondary text |
| `--destructive` | `oklch(0.704 0.191 22.216)` | `#F87171` | Dark mode error/review indicator |
| `--border` | `oklch(1 0 0 / 10%)` | `rgba(255,255,255,0.10)` | Subtle dark hairline borders |

#### Semantic & Status Accents (Restrained Editorial Accents)
| Role | Light Surface / Text | Dark Surface / Text | Usage |
| :--- | :--- | :--- | :--- |
| **Connected / Success** | `#ECFDF5` / `#065F46` (border `#A7F3D0`) | `#064E3B/40` / `#6EE7B7` | `connected` account, batch complete, saved draft |
| **Warning / Attention / Quota** | `#FFFBEB` / `#92400E` (border `#FDE68A`) | `#78350F/40` / `#FCD34D` | `rate_limited`, `quota_exceeded`, `expired` token, `insufficient_demand_signal` |
| **AI Suggestion Accent** | `border-l-2 border-indigo-600` (`#4F46E5`) + `#EEF2FF/50` | `border-l-2 border-indigo-400` + `#312E81/20` | Distinguishes **Creator OS suggests (angle & hook)** from **Audience Evidence** |
| **Planned Feature Badge** | `#F5F3FF` / `#5B21B6` dashed border `#C4B5FD` | `#2E1065/40` / `#C4B5FD` | `Planned — Content Studio v1` and `Planned — Future` badges |

---

### 3.2 Typography

- **Primary Sans (`--font-sans`):** `Geist` (`next/font/google`, weights `400`, `500`, `600`, `700`).
- **Monospace (`--font-mono`):** `Geist Mono` — used for numeric IDs, `platformAccountId`, `inputHash` skip counts, batch limits, script timecodes, and CLI/code hints.
- **Iconography:** `lucide-react` (`size-4` in buttons/nav, `size-3` inside badges).

| Role | Class / Spec | Size / Line Height | Weight | Tracking |
| :--- | :--- | :--- | :--- | :--- |
| **Page Title (`h1`)** | `text-2xl font-semibold` | `24px / 32px` | `600` | `-0.02em` |
| **Hero / KPI Score** | `text-3xl font-semibold tabular-nums` | `30px / 36px` | `600` | `-0.02em` |
| **Card Score (`demandScore`, `totalScore`)** | `text-2xl font-semibold tabular-nums` | `24px / 32px` | `600` | `-0.01em` |
| **Section Heading (`h2`)** | `text-lg font-semibold` | `18px / 28px` | `600` | `-0.01em` |
| **Card Title** | `font-heading text-base font-medium` | `16px / 22px` | `500` | `0` |
| **Body / Comment Text** | `text-sm` | `14px / 20px` | `400` | `0` |
| **Metadata / Table Head / Label** | `text-xs text-muted-foreground` | `12px / 16px` | `400–500` | `+0.01em` |
| **Badge / Pill** | `text-xs font-medium` | `12px / 16px` | `500` | `0` |

---

### 3.3 Spacing, Radii & Layout Grid

- **Base Radius (`--radius`):** `0.625rem` (`10px`)
  - `--radius-sm`: `6px` | `--radius-md`: `8px` (`Button`, inputs, inner comment rows) | `--radius-xl`: `14px` (`Card`) | `--radius-4xl`: `26px` (`Badge` full pill)
- **Spacing Rhythm:**
  - Page section stack: `gap-8` (`32px`) or `gap-10` (`40px`)
  - Card internal stack (`--card-spacing`): `16px` (`p-4`, `gap-4`); compact cards `12px` (`size="sm"`)
  - Action button rows: `gap-2` (`8px`)
  - Main workspace padding: `p-6` (`24px`) desktop, `p-4` (`16px`) mobile
  - Max reading width for narrow form/account views: `max-w-xl` (`576px`) to `max-w-6xl` (`1152px`) for multi-column boards/tables.

---

## 4. Component Patterns

1. **Navigation Shell (`Nav`):**
   - **Desktop (`>= 1024px`):** Fixed left sidebar `w-56` (`224px`), `border-r`, `bg-sidebar`, brand header `Creator OS` + environment badge (`Phase 1` / account switcher), vertical link list with `rounded-md px-2 py-1.5 text-sm`, active item `bg-accent font-medium`. Planned routes (`Content Studio`) display a compact `Planned` pill right-aligned. Footer contains a **Notifications** trigger with unread count badge (`Notification.read = false`).
   - **Mobile (`< 768px`):** Sticky `h-14` top bar with hamburger button (`Menu` icon), `Creator OS` title, and Notification bell; opens a full-height slide-over drawer (`w-64`) with backdrop.
2. **Evidence-First Card (`AudienceDemandCard`, `ContentOpportunity`, `RecommendationCard`):**
   - Header: Title (`CardTitle`) on left + tabular numeric score (`text-2xl font-semibold`) on right.
   - Row 1 (Component Scores): `flex-wrap gap-2` outline badges (`12 comments`, `9 unique people`, `4 source posts`, `recency 28`, `business relevance 18`).
   - Row 2 (Evidence Block): `bg-muted rounded-md p-3` showing *"What the audience evidence shows"* + scrollable list of representative comments (`@author` outline pill + verbatim text).
   - Row 3 (AI Suggestion Block — Recommendations only): `border-l-2 border-indigo-600 pl-3` distinguishing **Creator OS suggests — angle** and **Creator OS suggests — hook (creative, not an audience quote)**.
   - Footer (Planned on Recommendations): Primary/outline CTA `Save as Content Draft` (`MasterContent` status `idea`, marked `Planned — Content Studio v1`).
3. **Actionable Lead Card (`LeadCard`):**
   - Top row: Platform outline badge, `@author`, source post title (`truncate max-w-40`), right-aligned `intent` secondary badge + numeric `score`.
   - Body: Full comment text + metadata line (`confidence 92% · Reply directly and offer a scoping call`).
   - Optional Draft Drawer: `bg-muted rounded-md p-2` with explicit warning *"Draft (not sent — copy & send yourself):"* + copy button.
   - Action row: `Open` (links to `/comments?q=...`), `Generate Reply`, `Mark Contacted`, `Dismiss` (`ghost`).
4. **Data Tables (`Leads`, `Comments Explorer`, `Content Library`):**
   - Borderless outer container with hairline row dividers (`border-b`), sticky header on long lists, `max-w-md` wrapped comment cells, `whitespace-nowrap` dates/authors.
   - Mobile (`< 768px`): Horizontal scroll wrapper (`overflow-x-auto`) or stacked summary card fallback for CRM Leads.
5. **Interactive Modals & Drawers (`Analyze New Comments`):**
   - Triggered from `Accounts` card or `Today` header CTA.
   - Displays account scope (`@username` + `Real` / `Demo` badge), batch size selector (`10`, `25`, `50`, `All unanalyzed`), rule indicators (`Skip unchanged via inputHash`, `Exclude creator-authored comments`), progress bar, and structured outcome summary (`Analyzed`, `Skipped unchanged`, `Creator-excluded`, `Failed`, `Quota remaining`).

---

## 5. Responsive Breakpoints & Layout Rules

| Breakpoint | Shell Layout | Grid & Tables | Action Bars |
| :--- | :--- | :--- | :--- |
| **Desktop (`>= 1024px`)** | Persistent `w-56` left sidebar + `flex-1 p-6` main canvas | 2–3 column KPI/Community grids (`grid-cols-2` / `grid-cols-3`), 8-column Kanban horizontal scroll for Content Studio, full data tables | Inline horizontal button groups (`flex gap-2`) |
| **Tablet (`768px – 1023px`)** | Collapsible `w-56` drawer or compact `w-48` rail + `p-5` canvas | 2-column grids, split-pane Script Editor collapses to stacked panels | `flex-wrap gap-2` |
| **Mobile (`< 768px`)** | Sticky `56px` top bar + slide-over nav drawer + `p-4` canvas | Single-column card stack (`grid-cols-1`); tables use `overflow-x-auto` or mobile card view | Full-width or 2x2 wrapped action buttons (`min-h-[36px]` touch targets) |

---

## 6. Universal State Specifications (Loading / Empty / Error / Success)

Every screen MUST handle all four states explicitly rather than showing ambiguous blank panels:

1. **Loading State:**
   - Page/panel skeleton rows matching exact card/table geometry (`animate-pulse bg-muted rounded-md`), never layout-shifting spinners alone.
   - In-flight buttons show disabled state + inline spinner + gerund copy (`"Generating…"`, `"Syncing…"`, `"Analyzing batch…"`).
2. **Empty State:**
   - Honest explanation of *why* it is empty + single clear next step (never fake placeholder metrics):
     - No accounts connected → `"No Instagram account connected yet."` + `Connect Instagram` button.
     - No analyzed comments → `"No audience demands yet — run Analyze New Comments first."`
     - Insufficient demand signal → `"Not enough distinct, evidence-backed audience demand yet (need at least 3 recurring demands with 2+ comments each)."`
     - Unfiltered search yields 0 rows → `"No comments match your filter"` + `Clear filters` button.
3. **Error State:**
   - Inline bordered banner (`border-destructive/50 text-destructive bg-destructive/5 rounded-md p-3`) distinguishing specific failure modes:
     - `auth_failed` (Instagram OAuth expired) → `"Instagram authorization expired. Please disconnect and reconnect."`
     - `rate_limited` / `quota_exceeded` (Instagram or Gemini 429) → Amber/destructive banner: `"Gemini quota/rate limit reached — processed X of Y comments. Resume safely; already-analyzed comments will be skipped."`
     - `invalid_output` → `"The AI's output didn't validate even after a retry — try again."`
     - Partial batch failure → Shows exact failed comment count + `Retry failed items` action + link to `SystemLog`.
4. **Success State:**
   - Explicit count summary (`"Synced 12 posts/reels and 84 comments"`, `"Analyzed 25 new comments · 18 skipped (unchanged) · 4 creator comments excluded"`), non-blocking confirmation badge, and immediate revalidated UI update.

---

## 7. Ten Required Screens Blueprint

1. **01 — Application Navigation & Responsive Shell:** Unified IA (`Today`, `Audience Intelligence`, `Opportunities`, `Content Studio [Planned]`, `Comments`, `Content Library`, `Accounts`), Notification tray popover (`Planned`), mobile top bar & slide-over drawer.
2. **02 — Today / Action Center:** Summary strip with real counts, `🔥 Business` lead cards with reply draft box, `💬 Community` signal cards, `💡 Content Opportunities`, `⚠️ Attention` queue, plus planned Notifications drawer & quick `Analyze New Comments` trigger.
3. **03 — Audience Intelligence (Leads CRM & Community View):** Tabbed view (`Business Leads` table + `Community Members` state grid), implemented read-only columns vs. `Planned` inline CRM `status` selector & `notes` drawer.
4. **04 — Analyze New Comments (Incremental Batch Modal/Drawer):** Triggered from `Accounts` / `Today`, showing account scope, batch size selector, `inputHash` skip-unchanged & creator-authored exclusion indicators, live progress state, `quota_exceeded` & partial-failure retry states, empty & success summaries.
5. **05 — Audience Demand (`/opportunities` Top Section):** Per-account isolated deterministic demand cards (`Real Account` vs. `Demo Dataset` badge), component score badges, intent mix chips, representative comments, plus empty/loading states.
6. **06 — Recommended Next Videos (`/opportunities` Synthesis Section):** On-demand Gemini trigger per account, distinct **"What audience evidence shows"** vs. **"Creator OS suggests — angle & hook"** sections, `Save as Content Draft` (`MasterContent`, `Planned — Content Studio v1`), plus `insufficient_demand_signal`, `quota_exceeded`, loading, and success states.
7. **07 — Content Studio Landing (`Planned — Content Studio v1`):** 8-stage `MasterContent` pipeline board (`idea → research → scripted → recording → editing → ready → scheduled → published`), `contentPillar` filters, linked demand counts, clear `Planned — Content Studio v1` header banner.
8. **08 — Reel Script Editor (`Planned — Content Studio v1`):** Split-pane workspace — left column edits `MasterContent` fields (`title`, `topic`, `contentPillar`, `hook`, `coreIdea`, `cta`, `script`); right column pins linked `AudienceDemand` evidence & representative audience comments.
9. **09 — Content Calendar (`Planned — Content Studio v1`):** Weekly/monthly schedule grid showing `scheduled` and `published` `MasterContent` slots across platforms (`instagram`, `youtube`, `linkedin`), drag/reschedule affordances, and unscheduled `ready` queue.
10. **10 — Publishing Approval (`Planned — Content Studio v1 / Future`):** Human-in-the-loop pre-publish review checklist (hook verified, CTA verified, captions/assets attached, platform target confirmed, **Never auto-publishes** safeguard notice) with explicit `Approve for Manual Publish` / `Request Changes` gate.
