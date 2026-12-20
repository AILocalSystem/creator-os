# Creator OS — Master Product & Engineering Roadmap

**Repository:** `creator-os`  
**Operating Environment:** Antigravity 2.0 (see [`AGENTS.md`](AGENTS.md))  
**Verified Baseline:** Phases 1–6 Complete & Phase 7 Core Complete (`447b5c8`, branch `feature/phase-7-content-intelligence`, `302/302` automated tests passing, live Instagram Insights v26.0 verified, Phase 7C-2 optional & deferred)
**Active Branch:** `feature/phase-7-content-intelligence` (ready for pre-launch UX polish review before `main` merge)

---

## 1. Master Phase Status

| Phase | Title | Status | Verified Milestone / Evidence |
| :--- | :--- | :--- | :--- |
| **Phase 1** | Foundation & Stabilization | **Complete** | Isolated `prisma/test.db` runner (`scripts/run-tests.ts`), display fallbacks (`src/lib/display.ts`), canonical `APP_BASE_URL` OAuth & 30m state TTL (`4f6161a`), `SyncRun` operational tracking. |
| **Phase 2** | Audience Intelligence | **Complete** | Instagram sync (`src/lib/instagram/`), incremental AI comment analysis (`src/lib/ai/run-analysis-batch.ts`), creator exclusion & scoped Action Center (`be018b8`), Lead scoring (`src/lib/leads/`), Community signals (`src/lib/community/`), deterministic Audience Demand Engine (`src/lib/demand/`), Real/Demo workspace isolation, on-demand Gemini Recommendations + `Save as Draft` (`/opportunities`). |
| **Phase 3** | Content Studio | **Complete** | `/studio`, `/studio/new`, `/studio/[id]` (`f1fce3d`): `MasterContent` 6-section Reel script packages, beat timings, publishing assets, Hinglish + 45–60s defaults, immutable `sourceContextJson` evidence preservation, section/caption regeneration without overwriting user edits. |
| **Phase 4** | Content Planning & Calendar | **Complete** | `/studio/calendar` (`ceb67dd`): Monthly, Weekly & Agenda views (`Asia/Kolkata`), `plannedFor`/`plannedTimezone` decoupled from `reviewStatus`/`status`, post-approval edit invalidation (`Planned · Needs Re-Approval`), conflict warnings, Quick Idea, Archive/Restore. |
| **Phase 5** | Automated Instagram Publishing | **Intentionally Skipped** | Publishing remains strictly manual inside the Instagram app. No `PublishTarget`, automated container upload, or scheduled auto-publish workers will be built. |
| **Phase 6** | Performance Analytics & Feedback | **Complete** | Commit `2f351a8`: `/analytics` & `/analytics/[contentId]`, `AccountAnalyticsSnapshot` (daily `time_series` `reach`/`follows`), `AccountAnalyticsPeriodSnapshot` (`total_value` unique reach/views/engaged/interactions/link taps), `AnalyticsSnapshot` (media Insights incl. ms Reel watch times), manual post-to-MasterContent reconciliation (`src/lib/analytics/reconcile.ts`), `computePublishedPerformanceContext()`, live v26.0 Insights verified on a connected creator account. |
| **Phase 7** | Content Intelligence & Decision Support | **Core Complete** | **7A** (`bc30ece`, `83b2c2e`), **7B** (`9ae3e84`, `79bba3b`, `476007b`), **7C-1 & 7C-3** (`8a1245d`), **7D** (`1149f2a`), and **7E** (`447b5c8`): 14/14 verified Reels, deterministic 4D performance & pattern discovery, practical experiments, persisted 3-signal Next Content Ideas, opt-in Studio account learnings, Calendar planning mix, and per-post outcome comparison. **7C-2** (AI qualitative pattern synthesis) is **Optional & Deferred**. |
| **Phase 8** | Assisted Operations & Advanced Automation | **Not Started** | Human-approved reply/DM workflow assistance, notification tray surfacing (`Notification` model), and guarded operational automation — deferred until post-launch creator demand justifies it. |
| **Phase 9** | Deployment, Reliability & Operational Hardening | **Planned** | Hosting topology, production secrets/backup strategy, observability, rate-limit hardening, and automated regression CI gates. |
| **Phase 10** | Productization & Multi-user Support | **Optional** | Multi-tenant auth, billing, workspace roles, and generalized creator onboarding (only if productized beyond single-creator self-hosting). |

---

## 2. Core Product & Architecture Invariants

1. **Manual Instagram Publishing Only:** Creator OS prepares scripts, assets, and plans; the creator publishes manually on Instagram and reconciles posts back inside `/analytics`.
2. **Real vs. Demo Isolation:** Real account queries and recommendations never mix with `mock-*` demo datasets (`src/lib/accounts/server-scope.ts`).
3. **Deterministic Demand & Scoring Preserved:** `computeAudienceDemands()` (`src/lib/demand/compute-audience-demand.ts`) and `scoreLead()` (`src/lib/leads/score.ts`) remain pure, deterministic, and explainable — never collapsed into an opaque single number.
4. **Evidence-First AI (Zero Unsolicited Calls):** Gemini calls are strictly user-triggered (never on page load), schema-validated via Zod, and enforce strict separation between observed audience/metric evidence and AI suggestions.
5. **Correlation != Causation:** Analytics and pattern intelligence must surface sample sizes (`n`), confidence tiers, and missing-data limitations rather than claiming causal proof or fabricating benchmarks.
6. **Database Safety:** All automated tests run exclusively against `prisma/test.db`; `prisma/dev.db` is never reset or mutated by tests.

---

## 3. Phase 7 Delivery Status & Next Stage

See the Phase 7 Discovery Blueprint (`phase7_content_intelligence_discovery.md`) for architecture details:
- **7A (Complete — `bc30ece`, `83b2c2e`):** Content classification foundation, 14/14 verified historical Reels, Insights readiness diagnostics, and controlled Meta backfill.
- **7B (Complete — `9ae3e84`, `79bba3b`, `476007b`):** Deterministic 4-Dimension Outcome Engine vs account-specific baselines + creator-first UX terminology.
- **7C-1 & 7C-3 (Complete — `8a1245d`):** Deterministic `"What Can I Learn?"` pattern slicing (`>= 3` Reel threshold, outlier detection) + 2–4 deterministic experiment suggestions.
- **7C-2 (Optional & Deferred):** On-demand AI qualitative pattern explanations (not needed while deterministic pattern cards and 7D synthesis cover creator decision-making).
- **7D (Complete — `1149f2a`):** Persistent 3-signal Next Content Ideas & experiment hypotheses on `/opportunities`.
- **7E (Complete — `447b5c8`):** Recommendation-to-Studio handoff, opt-in verified account learnings in Studio, Calendar planning mix & experiment visibility, and published post outcome evaluation.
- **Recommended Next Stage:** Creator-First Pre-Launch UX Simplification (navigation consolidation, removing leaked technical/DB jargon, closing the manual publish → sync → link → outcome loop, and verifying the first live recommendation-backed post), followed by **Phase 9** deployment/backup hardening. **Phase 8** remains Not Started and unnecessary for initial daily solo-creator use.
