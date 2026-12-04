import { db } from "@/lib/db";
import { normalize as normalizeTopic } from "@/lib/topics/keyword-topic-engine";

// Phase 1 of the Audience Demand Engine: aggregate already-analyzed REAL
// interactions into recurring audience needs, deterministically (no Gemini
// call here — this reads CommentAnalysis rows the existing pipeline already
// wrote). Account scope is mandatory (accountId is required, not optional)
// so a real account's demands can never mix with mock/other-account data.

// A primaryCategory in this set is, on its own, a genuine piece of content
// demand (spec's signal list).
const PRIMARY_DEMAND_CATEGORIES = new Set([
  "TOPIC_REQUEST",
  "USE_CASE_REQUEST",
  "TUTORIAL_REQUEST",
  "RESOURCE_REQUEST",
  "FOLLOW_UP_QUESTION",
]);

// A non-null leadIntent in one of these is also genuine content demand
// (people wanting to learn) even though the AI classifies it under business
// signal — spec explicitly calls out TEACHING/TRAINING/WEBINAR/COURSE.
const DEMAND_LEAD_INTENTS = new Set(["TEACHING", "TRAINING", "WEBINAR", "COURSE"]);

// Full weight in intentQualityScore; FOLLOW_UP_QUESTION and a reinforcing
// EXPERIENCE_SHARED (see pass 2 below) count as a softer, half-weight signal.
const STRONG_CATEGORIES = new Set(["TOPIC_REQUEST", "USE_CASE_REQUEST", "TUTORIAL_REQUEST", "RESOURCE_REQUEST"]);

// Small, request-specific filler list — deliberately includes the exact
// words that separate "Template", "Template please", "I need this template",
// and "Send template" from each other, so all four collapse to one key.
const STOPWORDS = new Set([
  "i",
  "a",
  "an",
  "the",
  "this",
  "that",
  "these",
  "those",
  "please",
  "pls",
  "need",
  "needs",
  "needed",
  "want",
  "wants",
  "wanted",
  "send",
  "sends",
  "me",
  "my",
  "for",
  "can",
  "could",
  "you",
  "your",
  "do",
  "does",
  "did",
  "have",
  "has",
  "had",
  "will",
  "would",
  "is",
  "are",
  "be",
  "to",
  "of",
  "and",
  "or",
  "it",
  "in",
  "on",
  "at",
  "get",
  "gets",
  "give",
  "gives",
  "kindly",
  "check",
  "just",
]);

// ponytail: naive trailing-"s" strip, not a real stemmer — good enough to
// merge "template"/"templates"; add a real stemmer only if this starts
// visibly under/over-merging real data.
function extractTextKeywords(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .filter((w) => !STOPWORDS.has(w))
    .map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w));
  return [...new Set(words)].sort();
}

// Short, concrete comments ("Template", "Setup", "BRAIN") group by their own
// (stopword-stripped) words — Gemini's per-comment `topic` field is
// demonstrably inconsistent for these (confirmed against real data: the
// literal word "Template" was labeled "AI Automations", "AI workflows", and
// "templates" across different comments). Longer/substantive comments group
// by the AI's topic field instead, since a short-word cutoff naturally
// routes multi-word and multilingual comments there, where Gemini's own
// semantic understanding is more reliable than a stopword filter.
function demandKeyFor(text: string, topic: string): { key: string; label: string } {
  const textKeywords = extractTextKeywords(text);
  if (textKeywords.length > 0 && textKeywords.length <= 3) {
    const label = textKeywords.map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
    return { key: `text:${textKeywords.join(" ")}`, label };
  }
  const normalized = normalizeTopic(topic);
  return { key: `topic:${normalized}`, label: topic.trim() || "General" };
}

interface QualifyingMember {
  interactionId: string;
  text: string;
  authorUsername: string | null;
  audienceMemberId: string | null;
  contentId: string | null;
  publishedAt: Date | null;
  createdAt: Date;
  primaryCategory: string;
  businessSignal: boolean;
  leadIntent: string | null;
}

export interface AudienceDemand {
  key: string;
  label: string;
  demandScore: number;
  supportingCommentCount: number;
  uniqueAudienceCount: number;
  sourcePostCount: number;
  intentBreakdown: Record<string, number>;
  businessRelevance: number;
  recencySignal: number;
  representativeComments: Array<{ interactionId: string; text: string; authorUsername: string | null }>;
  accountId: string;
}

function clamp(n: number, lo = 0, hi = 100): number {
  return Math.max(lo, Math.min(hi, n));
}

function pickRepresentative(members: QualifyingMember[]): AudienceDemand["representativeComments"] {
  const sorted = [...members].sort(
    (a, b) => (b.publishedAt ?? b.createdAt).getTime() - (a.publishedAt ?? a.createdAt).getTime()
  );
  const seenAuthors = new Set<string>();
  const picked: QualifyingMember[] = [];
  for (const m of sorted) {
    const authorKey = m.audienceMemberId ?? m.interactionId;
    if (seenAuthors.has(authorKey)) continue;
    seenAuthors.add(authorKey);
    picked.push(m);
    if (picked.length === 3) break;
  }
  return picked.map((m) => ({ interactionId: m.interactionId, text: m.text, authorUsername: m.authorUsername }));
}

// Deterministic scoring formula (spec: no Gemini, must be reproducible).
// Weights sum to 1.0; businessRelevance is deliberately the smallest weight
// so a business/service signal can only nudge an already-qualifying demand,
// never manufacture one (comments only enter this pipeline at all if their
// primaryCategory/leadIntent is already a content-demand signal).
//   volumeScore   (comment count,        cap at ~7 comments)  weight 0.25
//   reachScore    (unique audience,      cap at 5 people)     weight 0.25
//   spreadScore   (distinct source posts,cap at 4 posts)      weight 0.15
//   recencyScore  (linear decay to 0 over 30 days)            weight 0.15
//   intentQualityScore (share of "strong" request categories) weight 0.15
//   businessRelevanceScore (share with businessSignal=true)   weight 0.05
function computeScores(members: QualifyingMember[]) {
  const commentCount = members.length;
  const uniqueAudienceCount = new Set(members.map((m) => m.audienceMemberId ?? m.interactionId)).size;
  const sourcePostCount = new Set(members.map((m) => m.contentId).filter((c): c is string => Boolean(c))).size;

  const latestTime = Math.max(...members.map((m) => (m.publishedAt ?? m.createdAt).getTime()));
  const daysSinceLatest = Math.max(0, (Date.now() - latestTime) / (1000 * 60 * 60 * 24));
  const recencyScore = clamp(Math.round(100 - daysSinceLatest * (100 / 30)));

  const intentBreakdown: Record<string, number> = {};
  let strongWeight = 0;
  let businessSignalCount = 0;
  for (const m of members) {
    intentBreakdown[m.primaryCategory] = (intentBreakdown[m.primaryCategory] ?? 0) + 1;
    strongWeight += STRONG_CATEGORIES.has(m.primaryCategory) ? 1 : 0.5;
    if (m.businessSignal) businessSignalCount++;
  }
  const intentQualityScore = clamp(Math.round((strongWeight / commentCount) * 100));
  const businessRelevanceScore = clamp(Math.round((businessSignalCount / commentCount) * 100));

  const volumeScore = clamp(commentCount * 15);
  const reachScore = clamp(uniqueAudienceCount * 20);
  const spreadScore = clamp(sourcePostCount * 25);

  const demandScore = Math.round(
    volumeScore * 0.25 +
      reachScore * 0.25 +
      spreadScore * 0.15 +
      recencyScore * 0.15 +
      intentQualityScore * 0.15 +
      businessRelevanceScore * 0.05
  );

  return { commentCount, uniqueAudienceCount, sourcePostCount, recencyScore, intentBreakdown, businessRelevanceScore, demandScore };
}

export async function computeAudienceDemands(accountId: string): Promise<AudienceDemand[]> {
  const interactions = await db.interaction.findMany({
    where: { accountId, analysis: { isNot: null } },
    select: {
      id: true,
      text: true,
      authorUsername: true,
      audienceMemberId: true,
      contentId: true,
      publishedAt: true,
      createdAt: true,
      analysis: { select: { primaryCategory: true, topic: true, businessSignal: true, leadIntent: true } },
    },
  });

  function toMember(i: (typeof interactions)[number]): QualifyingMember {
    return {
      interactionId: i.id,
      text: i.text,
      authorUsername: i.authorUsername,
      audienceMemberId: i.audienceMemberId,
      contentId: i.contentId,
      publishedAt: i.publishedAt,
      createdAt: i.createdAt,
      primaryCategory: i.analysis!.primaryCategory,
      businessSignal: i.analysis!.businessSignal,
      leadIntent: i.analysis!.leadIntent,
    };
  }

  const groups = new Map<string, { label: string; members: QualifyingMember[] }>();

  // Pass 1: primary demand signals seed the groups.
  for (const i of interactions) {
    const a = i.analysis!;
    const qualifies = PRIMARY_DEMAND_CATEGORIES.has(a.primaryCategory) || DEMAND_LEAD_INTENTS.has(a.leadIntent ?? "");
    if (!qualifies) continue;
    const { key, label } = demandKeyFor(i.text, a.topic ?? "");
    if (!groups.has(key)) groups.set(key, { label, members: [] });
    groups.get(key)!.members.push(toMember(i));
  }

  // Pass 2: EXPERIENCE_SHARED only reinforces an ALREADY-recurring demand —
  // it never spawns a new one by itself ("where it reveals a recurring
  // problem" = it matches a problem other people already raised).
  for (const i of interactions) {
    const a = i.analysis!;
    if (a.primaryCategory !== "EXPERIENCE_SHARED") continue;
    const { key } = demandKeyFor(i.text, a.topic ?? "");
    const group = groups.get(key);
    if (!group) continue;
    group.members.push(toMember(i));
  }

  const demands: AudienceDemand[] = [];
  for (const [key, { label, members }] of groups) {
    const scores = computeScores(members);
    demands.push({
      key,
      label,
      demandScore: scores.demandScore,
      supportingCommentCount: scores.commentCount,
      uniqueAudienceCount: scores.uniqueAudienceCount,
      sourcePostCount: scores.sourcePostCount,
      intentBreakdown: scores.intentBreakdown,
      businessRelevance: scores.businessRelevanceScore,
      recencySignal: scores.recencyScore,
      representativeComments: pickRepresentative(members),
      accountId,
    });
  }

  return demands.sort((a, b) => b.demandScore - a.demandScore);
}
