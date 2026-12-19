// Action-oriented comment categories (spec §8). SQLite has no enum type, so
// these are validated at the application boundary instead of the DB schema.

export const PRIMARY_CATEGORIES = [
  // CONTENT
  "NEW_VIDEO_IDEA",
  "FOLLOW_UP_QUESTION",
  "TOPIC_REQUEST",
  "USE_CASE_REQUEST",
  "FEATURE_REQUEST",
  "TUTORIAL_REQUEST",
  "CONTENT_GAP",
  // AUDIENCE
  "BEGINNER_QUESTION",
  "ADVANCED_QUESTION",
  "CONFUSION",
  "POSITIVE_FEEDBACK",
  "NEGATIVE_FEEDBACK",
  "TECHNICAL_CORRECTION",
  "DEBATE",
  "EXPERIENCE_SHARED",
  // BUSINESS
  "POTENTIAL_LEAD",
  "BUYING_INTENT",
  "SERVICE_REQUEST",
  "COLLABORATION",
  "RESOURCE_REQUEST",
  // OPERATIONS
  "SPAM",
  "BOT",
  "IRRELEVANT",
  "ABUSE",
  "OTHER",
] as const;

export type PrimaryCategory = (typeof PRIMARY_CATEGORIES)[number];

export const CATEGORY_GROUP: Record<PrimaryCategory, "CONTENT" | "AUDIENCE" | "BUSINESS" | "OPERATIONS"> = {
  NEW_VIDEO_IDEA: "CONTENT",
  FOLLOW_UP_QUESTION: "CONTENT",
  TOPIC_REQUEST: "CONTENT",
  USE_CASE_REQUEST: "CONTENT",
  FEATURE_REQUEST: "CONTENT",
  TUTORIAL_REQUEST: "CONTENT",
  CONTENT_GAP: "CONTENT",
  BEGINNER_QUESTION: "AUDIENCE",
  ADVANCED_QUESTION: "AUDIENCE",
  CONFUSION: "AUDIENCE",
  POSITIVE_FEEDBACK: "AUDIENCE",
  NEGATIVE_FEEDBACK: "AUDIENCE",
  TECHNICAL_CORRECTION: "AUDIENCE",
  DEBATE: "AUDIENCE",
  EXPERIENCE_SHARED: "AUDIENCE",
  POTENTIAL_LEAD: "BUSINESS",
  BUYING_INTENT: "BUSINESS",
  SERVICE_REQUEST: "BUSINESS",
  COLLABORATION: "BUSINESS",
  RESOURCE_REQUEST: "BUSINESS",
  SPAM: "OPERATIONS",
  BOT: "OPERATIONS",
  IRRELEVANT: "OPERATIONS",
  ABUSE: "OPERATIONS",
  OTHER: "OPERATIONS",
};

export const PLATFORMS = ["instagram", "youtube", "linkedin"] as const;
export type Platform = (typeof PLATFORMS)[number];

export const CONTENT_TYPES = ["reel", "short", "video", "post", "carousel", "article"] as const;
export type ContentType = (typeof CONTENT_TYPES)[number];

export const CONTENT_PIPELINE_STATUSES = [
  "idea",
  "research",
  "scripted",
  "recording",
  "editing",
  "ready",
  "scheduled",
  "published",
  "rejected",
] as const;
export type ContentPipelineStatus = (typeof CONTENT_PIPELINE_STATUSES)[number];

export const LEAD_STATUSES = [
  "new",
  "interested",
  "contacted",
  "qualified",
  "proposal",
  "client",
  "not_relevant",
  "closed",
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

// What the person wants (Lead.intent) — independent from LEAD_STAGES (how far
// along they are) and LEAD_STATUSES (the creator's own manual CRM lifecycle).
export const LEAD_INTENTS = [
  "SERVICE",
  "CONSULTING",
  "AI_AGENT_BUILD",
  "TEACHING",
  "TRAINING",
  "WEBINAR",
  "COURSE",
  "RESOURCE",
  "COLLABORATION",
  "SPEAKING",
  "OTHER",
] as const;
export type LeadIntent = (typeof LEAD_INTENTS)[number];

// How far the expressed intent has progressed (Lead.stage) — AI-derived from
// the interaction/conversation text, recomputed as new signals arrive.
export const LEAD_STAGES = [
  "discovery",
  "interest",
  "information_request",
  "pricing",
  "qualification",
  "high_intent",
  "follow_up_required",
  "converted",
  "lost",
  "not_a_lead",
] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];

// Derived behavioral classification (CommunityMember.state) — never assigned
// from a single interaction; see src/lib/community/compute-community-member.ts.
export const COMMUNITY_STATES = [
  "returning_engager",
  "meaningful_contributor",
  "superfan",
  "expert_or_peer",
  "potential_collaborator",
] as const;
export type CommunityState = (typeof COMMUNITY_STATES)[number];

export const NOTIFICATION_TYPES = [
  "service_lead",
  "high_intent_lead",
  "pricing_inquiry",
  "teaching_inquiry",
  "webinar_inquiry",
  "collaboration",
  "important_complaint",
  "high_value_community_interaction",
  "strong_content_opportunity",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

// A future-facing tagging vocabulary (spec §2 of the re-alignment): which of
// the creator's four objectives a piece of content or interaction serves.
// Deliberately NOT a scoring system yet — Phase 4 just needs the architecture
// to avoid assuming one universal "success" metric. Nothing writes this to
// the DB yet; CommentAnalysis's contentSignal/businessSignal/communitySignal
// booleans are the Phase 4-level version of the same idea. Revisit once an
// objective-level dashboard (spec §14) is actually being built.
export const CREATOR_OBJECTIVES = [
  "BRAND",
  "CONTENT_DEMAND",
  "COMMUNITY",
  "SERVICE_LEADS",
  "TEACHING",
  "WEBINAR",
  "COLLABORATION",
  "AUDIENCE_GROWTH",
] as const;
export type CreatorObjective = (typeof CREATOR_OBJECTIVES)[number];

// Content Studio v1 (Phase 3) — pure application-level vocabularies for
// MasterContent brief, script sections, and creator review workflow.
export const STUDIO_SOURCE_KINDS = ["recommendation", "manual"] as const;
export type StudioSourceKind = (typeof STUDIO_SOURCE_KINDS)[number];

export const STUDIO_REVIEW_STATUSES = [
  "not_started",
  "in_review",
  "approved",
  "changes_requested",
] as const;
export type StudioReviewStatus = (typeof STUDIO_REVIEW_STATUSES)[number];

export const STUDIO_LANGUAGES = [
  "hinglish",
  "english",
  "hindi_english_mix",
] as const;
export type StudioLanguage = (typeof STUDIO_LANGUAGES)[number];

export const STUDIO_TONES = [
  "practical_direct",
  "conversational_casual",
  "founder_story",
  "educational_breakdown",
] as const;
export type StudioTone = (typeof STUDIO_TONES)[number];

export const STUDIO_DURATION_PRESETS = ["30s", "45_60s", "60_90s"] as const;
export type StudioDurationPreset = (typeof STUDIO_DURATION_PRESETS)[number];

export const STUDIO_FORMATS = ["talking_head_reel"] as const;
export type StudioFormat = (typeof STUDIO_FORMATS)[number];

export const PLANNER_CONTENT_FORMATS = [
  "talking_head_reel",
  "carousel",
  "single_post",
  "educational_short",
] as const;
export type PlannerContentFormat = (typeof PLANNER_CONTENT_FORMATS)[number];

export const TIMEZONE_ALLOWLIST = ["Asia/Kolkata"] as const;
export type CreatorTimezone = (typeof TIMEZONE_ALLOWLIST)[number];

export const SCRIPT_SECTION_KEYS = [
  "hook",
  "problem",
  "context",
  "core_explanation",
  "practical_example",
  "cta",
] as const;
export type ScriptSectionKey = (typeof SCRIPT_SECTION_KEYS)[number];
