# Creator OS — Master Product & Engineering Roadmap

**Repository:** `creator-os`  
**Operating Environment:** Antigravity 2.0 (see [`AGENTS.md`](AGENTS.md))  
**Verified Baseline:** Phase 6 Complete (`2f351a8`, branch `feature/phase-6-performance-analytics`, `258/258` automated tests passing, live Instagram Insights v26.0 verified)  
**Active Discovery Branch:** `feature/phase-7-content-intelligence` (branched from `2f351a8`)

---

## 1. Master Phase Status

| Phase | Title | Status | Verified Milestone / Evidence |
| :--- | :--- | :--- | :--- |
| **Phase 1** | Foundation & Stabilization | **Complete** | Isolated `prisma/test.db` runner (`scripts/run-tests.ts`), display fallbacks (`src/lib/display.ts`), canonical `APP_BASE_URL` OAuth & 30m state TTL (`4f6161a`), `SyncRun` operational tracking. |
| **Phase 2** | Audience Intelligence | **Complete** | Instagram sync (`src/lib/instagram/`), incremental AI comment analysis (`src/lib/ai/run-analysis-batch.ts`), creator exclusion & scoped Action Center (`be018b8`), Lead scoring (`src/lib/leads/`), Community signals (`src/lib/community/`), deterministic Audience Demand Engine (`src/lib/demand/`), Real/Demo workspace isolation, on-demand Gemini Recommendations + `Save as Draft` (`/opportunities`). |
| **Phase 3** | Content Studio | **Complete** | `/studio`, `/studio/new`, `/studio/[id]` (`f1fce3d`): `MasterContent` 6-section Reel script packages, beat timings, publishing assets, Hinglish + 45–60s defaults, immutable `sourceContextJson` evidence preservation, section/caption regeneration without overwriting user edits. |
| **Phase 4** | Content Planning & Calendar | **Complete** | `/studio/calendar` (`ceb67dd`): Monthly, Weekly & Agenda views (`Asia/Kolkata`), `plannedFor`/`plannedTimezone` decoupled from `reviewStatus`/`status`, post-approval edit invalidation (`Planned · Needs Re-Approval`), conflict warnings, Quick Idea, Archive/Restore. |
| **Phase 5** | Automated Instagram Publishing | **Intentionally Skipped** | Publishing remains strictly manual inside the Instagram app. No `PublishTarget`, automated container upload, or scheduled auto-publish workers will be built. |
| **Phase 6** | Performance Analytics & Feedback | **Complete** | Commit `2f351a8`: `/analytics` & `/analytics/[contentId]`, `AccountAnalyticsSnapshot` (daily `time_series` `reach`/`follows`), `AccountAnalyticsPeriodSnapshot` (`total_value` unique reach/views/engaged/interactions/link taps), `AnalyticsSnapshot` (media Insights incl. ms Reel watch times), manual post-to-MasterContent reconciliation (`src/lib/analytics/reconcile.ts`), `computePublishedPerformanceContext()`, live v26.0 Insights verified on `@example_creator`. |
| **Phase 7** | Content Intelligence & Decision Support | **Next (Discovery)** | Closed-loop decision intelligence connecting Audience Demand + 4D Content Performance + Business Outcomes → Pattern Discovery → Testable Next Content Recommendations & Experiments → Studio & Calendar integration. |
| **Phase 8** | Assisted Operations & Advanced Automation | **Planned** | Human-approved reply/DM workflow assistance, notification tray surfacing (`Notification` model), and guarded operational automation only where justified. |
| **Phase 9** | Deployment, Reliability & Operational Hardening | **Planned** | Hosting topology, production secrets/backup strategy, observability, rate-limit hardening, and automated regression CI gates. |
| **Phase 10** | Productization & Multi-user Support | **Optional Future Direction** | Multi-tenant auth, billing, workspace roles, and generalized creator onboarding (only if productized beyond `@example_creator`). |

---

## 2. Core Product & Architecture Invariants

1. **Manual Instagram Publishing Only:** Creator OS prepares scripts, assets, and plans; the creator publishes manually on Instagram and reconciles posts back inside `/analytics`.
2. **Real vs. Demo Isolation:** Real account queries and recommendations never mix with `mock-*` demo datasets (`src/lib/accounts/server-scope.ts`).
3. **Deterministic Demand & Scoring Preserved:** `computeAudienceDemands()` (`src/lib/demand/compute-audience-demand.ts`) and `scoreLead()` (`src/lib/leads/score.ts`) remain pure, deterministic, and explainable — never collapsed into an opaque single number.
4. **Evidence-First AI (Zero Unsolicited Calls):** Gemini calls are strictly user-triggered (never on page load), schema-validated via Zod, and enforce strict separation between observed audience/metric evidence and AI suggestions.
5. **Correlation != Causation:** Analytics and pattern intelligence must surface sample sizes (`n`), confidence tiers, and missing-data limitations rather than claiming causal proof or fabricating benchmarks.
6. **Database Safety:** All automated tests run exclusively against `prisma/test.db`; `prisma/dev.db` is never reset or mutated by tests.

---

## 3. Immediate Next Sequence (Phase 7)

See the Phase 7 Discovery Blueprint for full technical details, schemas, risks, and acceptance criteria:
- **7A:** Content Data & Performance Readiness (live post Insights readiness + historical standalone content metadata enrichment + readiness diagnostics)
- **7B:** Content Performance Intelligence (deterministic 4-Dimension Outcome Engine vs account-specific baselines + sample-size confidence tiers)
- **7C:** Content Pattern Discovery (`7C-1` deterministic pattern slicing across pillar/format/hook/CTA/language/duration + `7C-2` optional on-demand AI qualitative synthesis & experiment hypotheses)
- **7D:** Next Content Recommendations & Testable Experiments (upgraded multi-signal `/opportunities` recommendations with persisted tracking & explicit confidence/limitations)
- **7E:** Studio & Calendar Integration (pattern-aware Studio drafting, experiment/pillar cues in Calendar, and post-publish outcome comparison in `/analytics`)
