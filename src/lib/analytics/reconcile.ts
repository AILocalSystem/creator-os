import { db } from "@/lib/db";

export type ReconcileErrorCode =
  | "not_found"
  | "forbidden"
  | "duplicate_link_confirmation_required"
  | "already_linked"
  | "validation_error";

export interface ReconciliationCandidate {
  id: string;
  accountId: string;
  title: string;
  topic: string | null;
  contentPillar: string | null;
  format: string;
  status: string;
  reviewStatus: string;
  plannedFor: string | null;
  updatedAt: string;
  linkedSamePlatformCount: number;
  suggestedMatchReason: string | null;
}

export type ListReconciliationCandidatesResult =
  | {
      ok: true;
      content: {
        id: string;
        accountId: string;
        platform: string;
        contentType: string;
        mediaProductType: string | null;
        caption: string | null;
        title: string | null;
        publishedAt: string | null;
        masterContentId: string | null;
        isStandalone: boolean;
      };
      candidates: ReconciliationCandidate[];
    }
  | {
      ok: false;
      code: ReconcileErrorCode;
      error: string;
    };

export type LinkContentResult =
  | {
      ok: true;
      contentId: string;
      masterContentId: string;
      masterContentStatus: string;
    }
  | {
      ok: false;
      code: ReconcileErrorCode;
      error: string;
      existingContentId?: string;
    };

export type UnlinkContentResult =
  | {
      ok: true;
      contentId: string;
      previousMasterContentId: string | null;
      revertedMasterContentStatus: string | null;
    }
  | {
      ok: false;
      code: ReconcileErrorCode;
      error: string;
    };

export type SetStandaloneResult =
  | {
      ok: true;
      contentId: string;
      isStandalone: boolean;
    }
  | {
      ok: false;
      code: ReconcileErrorCode;
      error: string;
    };

const HINT_STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "your",
  "you",
  "how",
  "what",
  "why",
  "into",
  "about",
  "reel",
  "video",
  "post",
]);

function extractHintTokens(text: string | null | undefined): Set<string> {
  if (!text) return new Set();
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !HINT_STOPWORDS.has(w));
  return new Set(words);
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function buildSuggestedMatchHint(
  content: { title: string | null; caption: string | null; publishedAt: Date | null },
  master: { title: string; topic: string | null; plannedFor: Date | null }
): { score: number; reason: string | null } {
  const reasons: string[] = [];
  let score = 0;

  const contentTokens = extractHintTokens(
    [content.title, content.caption].filter(Boolean).join(" ")
  );
  const masterTokens = extractHintTokens(
    [master.title, master.topic].filter(Boolean).join(" ")
  );

  let overlapCount = 0;
  for (const token of masterTokens) {
    if (contentTokens.has(token)) {
      overlapCount += 1;
    }
  }
  if (overlapCount >= 2) {
    score += overlapCount * 10;
    reasons.push("Title/caption keyword overlap");
  } else if (overlapCount === 1 && masterTokens.size <= 3) {
    score += 5;
    reasons.push("Keyword overlap");
  }

  if (content.publishedAt && master.plannedFor) {
    const diffMs = Math.abs(content.publishedAt.getTime() - master.plannedFor.getTime());
    if (diffMs <= SEVEN_DAYS_MS) {
      score += 15;
      reasons.push("Planned within 7 days of publish");
    }
  }

  return {
    score,
    reason:
      reasons.length > 0
        ? `Suggested match (${reasons.join(" + ")}) — confirm manually`
        : null,
  };
}

function getCandidateStatusRank(status: string, reviewStatus: string): number {
  if (status === "scheduled") return 0;
  if (status === "ready") return 1;
  if (reviewStatus === "approved") return 2;
  if (status === "editing" || status === "recording") return 3;
  if (status === "scripted") return 4;
  if (status === "research" || status === "idea") return 5;
  if (status === "published") return 6;
  return 7;
}

/**
 * Lists scoped same-account `MasterContent` candidates for manual linking.
 * May attach read-only `suggestedMatchReason` hints; NEVER auto-links.
 */
export async function listReconciliationCandidates(
  contentId: string,
  scopedAccountIds: readonly string[],
  options: { includeRejected?: boolean } = {}
): Promise<ListReconciliationCandidatesResult> {
  const content = await db.content.findUnique({
    where: { id: contentId },
    select: {
      id: true,
      accountId: true,
      platform: true,
      contentType: true,
      mediaProductType: true,
      caption: true,
      title: true,
      publishedAt: true,
      masterContentId: true,
      isStandalone: true,
    },
  });

  if (!content) {
    return { ok: false, code: "not_found", error: "Published post not found." };
  }
  if (!scopedAccountIds.includes(content.accountId)) {
    return {
      ok: false,
      code: "forbidden",
      error: "Published post is outside active account scope.",
    };
  }

  const masters = await db.masterContent.findMany({
    where: {
      accountId: content.accountId,
      ...(options.includeRejected ? {} : { status: { not: "rejected" } }),
    },
    select: {
      id: true,
      accountId: true,
      title: true,
      topic: true,
      contentPillar: true,
      format: true,
      status: true,
      reviewStatus: true,
      plannedFor: true,
      updatedAt: true,
      content: {
        where: {
          platform: content.platform,
          id: { not: content.id },
        },
        select: { id: true },
      },
    },
  });

  const enriched = masters.map((m) => {
    const hint = buildSuggestedMatchHint(content, m);
    const rank = getCandidateStatusRank(m.status, m.reviewStatus);
    const referenceMs = (m.plannedFor ?? m.updatedAt).getTime();
    const publishedMs = content.publishedAt?.getTime() ?? null;
    const distanceMs =
      publishedMs !== null ? Math.abs(publishedMs - referenceMs) : Number.MAX_SAFE_INTEGER;

    return {
      candidate: {
        id: m.id,
        accountId: m.accountId,
        title: m.title,
        topic: m.topic,
        contentPillar: m.contentPillar,
        format: m.format,
        status: m.status,
        reviewStatus: m.reviewStatus,
        plannedFor: m.plannedFor ? m.plannedFor.toISOString() : null,
        updatedAt: m.updatedAt.toISOString(),
        linkedSamePlatformCount: m.content.length,
        suggestedMatchReason: hint.reason,
      } satisfies ReconciliationCandidate,
      hintScore: hint.score,
      rank,
      distanceMs,
      updatedMs: m.updatedAt.getTime(),
    };
  });

  enriched.sort((a, b) => {
    if (b.hintScore !== a.hintScore) return b.hintScore - a.hintScore;
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.distanceMs !== b.distanceMs) return a.distanceMs - b.distanceMs;
    return b.updatedMs - a.updatedMs;
  });

  return {
    ok: true,
    content: {
      ...content,
      publishedAt: content.publishedAt ? content.publishedAt.toISOString() : null,
    },
    candidates: enriched.map((e) => e.candidate),
  };
}

/**
 * Manually links a synced `Content` post to a same-account `MasterContent` draft.
 * Preserves all Studio scripts, captions, hooks, planned dates, and source evidence.
 */
export async function linkContentToMasterContent(
  scopedAccountIds: readonly string[],
  input: {
    contentId: string;
    masterContentId: string;
    allowMultipleSamePlatformLinks?: boolean;
    markMasterContentPublished?: boolean;
  }
): Promise<LinkContentResult> {
  return db.$transaction(async (tx) => {
    const content = await tx.content.findUnique({
      where: { id: input.contentId },
      select: {
        id: true,
        accountId: true,
        platform: true,
        masterContentId: true,
      },
    });
    if (!content) {
      return { ok: false, code: "not_found", error: "Published post not found." };
    }
    if (!scopedAccountIds.includes(content.accountId)) {
      return {
        ok: false,
        code: "forbidden",
        error: "Published post is outside active account scope.",
      };
    }

    const master = await tx.masterContent.findUnique({
      where: { id: input.masterContentId },
      select: {
        id: true,
        accountId: true,
        status: true,
      },
    });
    if (!master) {
      return { ok: false, code: "not_found", error: "MasterContent draft not found." };
    }
    if (!scopedAccountIds.includes(master.accountId)) {
      return {
        ok: false,
        code: "forbidden",
        error: "MasterContent draft is outside active account scope.",
      };
    }
    if (content.accountId !== master.accountId) {
      return {
        ok: false,
        code: "forbidden",
        error: "Cannot link a post to a MasterContent draft from a different account.",
      };
    }

    const existingDuplicate = await tx.content.findFirst({
      where: {
        accountId: content.accountId,
        platform: content.platform,
        masterContentId: master.id,
        id: { not: content.id },
      },
      select: { id: true },
    });

    if (existingDuplicate && input.allowMultipleSamePlatformLinks !== true) {
      return {
        ok: false,
        code: "duplicate_link_confirmation_required",
        existingContentId: existingDuplicate.id,
        error:
          "Another post on this platform is already linked to that MasterContent draft. Confirm duplicate link to proceed.",
      };
    }

    await tx.content.update({
      where: { id: content.id },
      data: {
        masterContentId: master.id,
        isStandalone: false,
      },
    });

    let masterStatus = master.status;
    if (input.markMasterContentPublished === true && master.status !== "rejected") {
      const updatedMaster = await tx.masterContent.update({
        where: { id: master.id },
        data: { status: "published" },
        select: { status: true },
      });
      masterStatus = updatedMaster.status;
    }

    return {
      ok: true,
      contentId: content.id,
      masterContentId: master.id,
      masterContentStatus: masterStatus,
    };
  });
}

/**
 * Unlinks a `Content` row from its `MasterContent` without deleting snapshots,
 * interactions, leads, or Studio creative assets.
 */
export async function unlinkContentFromMasterContent(
  scopedAccountIds: readonly string[],
  input: {
    contentId: string;
    revertStatus?: boolean;
  }
): Promise<UnlinkContentResult> {
  return db.$transaction(async (tx) => {
    const content = await tx.content.findUnique({
      where: { id: input.contentId },
      select: {
        id: true,
        accountId: true,
        masterContentId: true,
      },
    });
    if (!content) {
      return { ok: false, code: "not_found", error: "Published post not found." };
    }
    if (!scopedAccountIds.includes(content.accountId)) {
      return {
        ok: false,
        code: "forbidden",
        error: "Published post is outside active account scope.",
      };
    }

    const previousMasterContentId = content.masterContentId;
    if (!previousMasterContentId) {
      return {
        ok: true,
        contentId: content.id,
        previousMasterContentId: null,
        revertedMasterContentStatus: null,
      };
    }

    await tx.content.update({
      where: { id: content.id },
      data: { masterContentId: null },
    });

    let revertedStatus: string | null = null;
    if (input.revertStatus === true) {
      const remainingLinks = await tx.content.count({
        where: { masterContentId: previousMasterContentId },
      });
      if (remainingLinks === 0) {
        const master = await tx.masterContent.findUnique({
          where: { id: previousMasterContentId },
          select: {
            id: true,
            status: true,
            reviewStatus: true,
            plannedFor: true,
            scriptPackageJson: true,
          },
        });
        if (master && master.status === "published") {
          const nextStatus =
            master.reviewStatus === "approved"
              ? master.plannedFor
                ? "scheduled"
                : "ready"
              : master.scriptPackageJson
                ? "scripted"
                : "idea";
          const updated = await tx.masterContent.update({
            where: { id: master.id },
            data: { status: nextStatus },
            select: { status: true },
          });
          revertedStatus = updated.status;
        }
      }
    }

    return {
      ok: true,
      contentId: content.id,
      previousMasterContentId,
      revertedMasterContentStatus: revertedStatus,
    };
  });
}

export async function setContentStandalone(
  scopedAccountIds: readonly string[],
  contentId: string,
  isStandalone: boolean
): Promise<SetStandaloneResult> {
  const content = await db.content.findUnique({
    where: { id: contentId },
    select: {
      id: true,
      accountId: true,
      masterContentId: true,
    },
  });
  if (!content) {
    return { ok: false, code: "not_found", error: "Published post not found." };
  }
  if (!scopedAccountIds.includes(content.accountId)) {
    return {
      ok: false,
      code: "forbidden",
      error: "Published post is outside active account scope.",
    };
  }
  if (isStandalone && content.masterContentId) {
    return {
      ok: false,
      code: "already_linked",
      error: "Unlink the MasterContent draft before marking this post as standalone.",
    };
  }

  const updated = await db.content.update({
    where: { id: content.id },
    data: { isStandalone },
    select: { id: true, isStandalone: true },
  });

  return {
    ok: true,
    contentId: updated.id,
    isStandalone: updated.isStandalone,
  };
}
