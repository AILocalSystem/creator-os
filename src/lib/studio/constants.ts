// Strictly client-safe Content Studio v1 constants, labels, and defaults.
// Never import `@/lib/db` or `@/lib/env` from this module.
import {
  CONTENT_PIPELINE_STATUSES,
  PLANNER_CONTENT_FORMATS,
  SCRIPT_SECTION_KEYS,
  STUDIO_DURATION_PRESETS,
  STUDIO_FORMATS,
  STUDIO_LANGUAGES,
  STUDIO_REVIEW_STATUSES,
  STUDIO_SOURCE_KINDS,
  STUDIO_TONES,
  TIMEZONE_ALLOWLIST,
  type ContentPipelineStatus,
  type CreatorTimezone,
  type PlannerContentFormat,
  type ScriptSectionKey,
  type StudioDurationPreset,
  type StudioFormat,
  type StudioLanguage,
  type StudioReviewStatus,
  type StudioSourceKind,
  type StudioTone,
} from "@/lib/enums";

export {
  CONTENT_PIPELINE_STATUSES,
  PLANNER_CONTENT_FORMATS,
  SCRIPT_SECTION_KEYS,
  STUDIO_DURATION_PRESETS,
  STUDIO_FORMATS,
  STUDIO_LANGUAGES,
  STUDIO_REVIEW_STATUSES,
  STUDIO_SOURCE_KINDS,
  STUDIO_TONES,
  TIMEZONE_ALLOWLIST,
  type ContentPipelineStatus,
  type CreatorTimezone,
  type PlannerContentFormat,
  type ScriptSectionKey,
  type StudioDurationPreset,
  type StudioFormat,
  type StudioLanguage,
  type StudioReviewStatus,
  type StudioSourceKind,
  type StudioTone,
};

export const DEFAULT_CREATOR_TIMEZONE: CreatorTimezone = "Asia/Kolkata";
export const DEFAULT_PLANNED_TIME_IST = "19:00";
export const ALLOWED_PLANNER_TIMEZONES = TIMEZONE_ALLOWLIST;
export type AllowedPlannerTimezone = CreatorTimezone;

export const PIPELINE_STATUS_LABELS: Record<ContentPipelineStatus, string> = {
  idea: "Idea",
  research: "Research",
  scripted: "Scripted",
  recording: "Recording",
  editing: "Editing",
  ready: "Ready",
  scheduled: "Scheduled",
  published: "Published",
  rejected: "Rejected",
};

export const PLANNER_FORMAT_LABELS: Record<PlannerContentFormat, string> = {
  talking_head_reel: "Talking-Head Reel",
  carousel: "Carousel",
  single_post: "Single Post",
  educational_short: "Educational Short",
};

export const CALENDAR_DISPLAY_STATES = [
  "scheduled",
  "scheduled_overdue",
  "planned_needs_reapproval",
  "planned_changes_requested",
  "planned_in_review",
  "planned_idea",
  "ready_unscheduled",
  "unplanned_draft",
  "rejected",
  "published",
] as const;
export type CalendarDisplayState = (typeof CALENDAR_DISPLAY_STATES)[number];

export const CALENDAR_DISPLAY_STATE_LABELS: Record<CalendarDisplayState, string> = {
  scheduled: "Approved · Scheduled",
  scheduled_overdue: "Past Planned Date",
  planned_needs_reapproval: "Planned · Needs Re-Approval",
  planned_changes_requested: "Planned · Changes Requested",
  planned_in_review: "Planned · In Review",
  planned_idea: "Planned · Idea",
  ready_unscheduled: "Approved · Ready to Plan",
  unplanned_draft: "Unplanned Draft",
  rejected: "Rejected / Archived",
  published: "Published",
};

export const STUDIO_SOURCE_KIND_LABELS: Record<StudioSourceKind, string> = {
  recommendation: "From Audience Recommendation",
  manual: "Manual Topic",
};

export const STUDIO_REVIEW_STATUS_LABELS: Record<StudioReviewStatus, string> = {
  not_started: "Not Started",
  in_review: "In Review",
  approved: "Approved",
  changes_requested: "Changes Requested",
};

export const STUDIO_LANGUAGE_LABELS: Record<StudioLanguage, string> = {
  hinglish: "Hinglish (Conversational)",
  english: "English",
  hindi_english_mix: "Hindi + English Mix",
};

export const STUDIO_TONE_LABELS: Record<StudioTone, string> = {
  practical_direct: "Practical & Direct",
  conversational_casual: "Conversational & Casual",
  founder_story: "Founder Story",
  educational_breakdown: "Educational Breakdown",
};

export const STUDIO_DURATION_PRESET_CONFIG: Record<
  StudioDurationPreset,
  { targetSec: number; minSec: number; maxSec: number; label: string }
> = {
  "30s": { targetSec: 30, minSec: 25, maxSec: 35, label: "30 sec (Quick Reel)" },
  "45_60s": { targetSec: 55, minSec: 45, maxSec: 60, label: "45–60 sec (Standard Reel)" },
  "60_90s": { targetSec: 75, minSec: 60, maxSec: 90, label: "60–90 sec (Deep Breakdown)" },
};

export const STUDIO_DURATION_PRESET_LABELS: Record<StudioDurationPreset, string> = {
  "30s": STUDIO_DURATION_PRESET_CONFIG["30s"].label,
  "45_60s": STUDIO_DURATION_PRESET_CONFIG["45_60s"].label,
  "60_90s": STUDIO_DURATION_PRESET_CONFIG["60_90s"].label,
};

export const DEFAULT_STUDIO_DURATION_PRESET: StudioDurationPreset = "45_60s";
export const DEFAULT_STUDIO_TARGET_DURATION_SEC =
  STUDIO_DURATION_PRESET_CONFIG[DEFAULT_STUDIO_DURATION_PRESET].targetSec;

export const STUDIO_FORMAT_LABELS: Record<StudioFormat, string> = {
  talking_head_reel: "Talking-Head Reel",
};

export const SCRIPT_SECTION_LABELS: Record<ScriptSectionKey, string> = {
  hook: "Hook",
  problem: "Problem",
  context: "Context",
  core_explanation: "Core Explanation",
  practical_example: "Practical Example",
  cta: "CTA",
};

export const SCRIPT_SECTION_DEFAULT_WEIGHTS: Record<ScriptSectionKey, number> = {
  hook: 0.09,
  problem: 0.14,
  context: 0.13,
  core_explanation: 0.31,
  practical_example: 0.22,
  cta: 0.11,
};

export const STUDIO_WORDS_PER_SECOND = 2.4;
export const STUDIO_DURATION_DRIFT_TOLERANCE_SEC = 10;

export interface StudioBriefData {
  audience: string;
  objective: string;
  language: StudioLanguage;
  tone: StudioTone;
  durationPreset: StudioDurationPreset;
  targetDurationSec: number;
  format: StudioFormat;
}

export function resolveDurationPresetFromSeconds(seconds: number): StudioDurationPreset {
  if (seconds <= 38) return "30s";
  if (seconds <= 65) return "45_60s";
  return "60_90s";
}

export function createDefaultStudioBrief(
  overrides: Partial<StudioBriefData> = {}
): StudioBriefData {
  const durationPreset =
    overrides.durationPreset ??
    (overrides.targetDurationSec !== undefined
      ? resolveDurationPresetFromSeconds(overrides.targetDurationSec)
      : DEFAULT_STUDIO_DURATION_PRESET);
  const targetDurationSec =
    overrides.targetDurationSec ?? STUDIO_DURATION_PRESET_CONFIG[durationPreset].targetSec;

  return {
    audience:
      overrides.audience?.trim() ||
      "Indian founders, builders, and operators looking for practical AI workflows",
    objective:
      overrides.objective?.trim() ||
      "Explain one clear workflow step-by-step and invite genuine questions or implementation inquiries",
    language: overrides.language ?? "hinglish",
    tone: overrides.tone ?? "practical_direct",
    durationPreset,
    targetDurationSec,
    format: overrides.format ?? "talking_head_reel",
  };
}
