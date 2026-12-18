import type {
  InsightsProvider,
  NormalizedAccountInsightsResult,
  NormalizedMediaInsightsResult,
} from "@/lib/social/provider";

export interface ScriptedInsightsHandlers {
  onAccountInsights?: (args: {
    accessToken: string;
    igUserId: string;
    sinceUnix: number;
    untilUnix: number;
    includeFollowerDelta?: boolean;
    includePeriodTotals?: boolean;
  }) => Promise<NormalizedAccountInsightsResult> | NormalizedAccountInsightsResult;
  onMediaInsights?: (args: {
    accessToken: string;
    platformMediaId: string;
    mediaProductType?: string | null;
    mediaType?: string | null;
  }) => Promise<NormalizedMediaInsightsResult> | NormalizedMediaInsightsResult;
}

/**
 * Deterministic mocked InsightsProvider for automated tests — never performs
 * live HTTP requests against graph.instagram.com.
 */
export class ScriptedInsightsProvider implements InsightsProvider {
  accountCalls: Array<{
    igUserId: string;
    sinceUnix: number;
    untilUnix: number;
    includePeriodTotals?: boolean;
  }> = [];
  mediaCalls: Array<{
    platformMediaId: string;
    mediaProductType?: string | null;
    mediaType?: string | null;
  }> = [];

  constructor(private handlers: ScriptedInsightsHandlers = {}) {}

  async getAccountInsights(
    accessToken: string,
    igUserId: string,
    options: {
      sinceUnix: number;
      untilUnix: number;
      includeFollowerDelta?: boolean;
      includePeriodTotals?: boolean;
    }
  ): Promise<NormalizedAccountInsightsResult> {
    this.accountCalls.push({
      igUserId,
      sinceUnix: options.sinceUnix,
      untilUnix: options.untilUnix,
      includePeriodTotals: options.includePeriodTotals,
    });
    if (this.handlers.onAccountInsights) {
      return this.handlers.onAccountInsights({
        accessToken,
        igUserId,
        sinceUnix: options.sinceUnix,
        untilUnix: options.untilUnix,
        includeFollowerDelta: options.includeFollowerDelta,
        includePeriodTotals: options.includePeriodTotals,
      });
    }
    return {
      apiVersion: "v26.0",
      followerCountTotal: null,
      followerCountStatus: "null_pending",
      days: [],
      periodSummary: null,
      metricStatus: {},
      rateLimit: {
        usagePercentMax: 5,
        estimatedTimeToRegainAccessMin: 0,
        shouldThrottle: false,
      },
      rawMetadata: { apiVersion: "v26.0" },
    };
  }

  async getMediaInsights(
    accessToken: string,
    platformMediaId: string,
    options: { mediaProductType?: string | null; mediaType?: string | null }
  ): Promise<NormalizedMediaInsightsResult> {
    this.mediaCalls.push({
      platformMediaId,
      mediaProductType: options.mediaProductType,
      mediaType: options.mediaType,
    });
    if (this.handlers.onMediaInsights) {
      return this.handlers.onMediaInsights({
        accessToken,
        platformMediaId,
        mediaProductType: options.mediaProductType,
        mediaType: options.mediaType,
      });
    }
    return {
      platformMediaId,
      apiVersion: "v26.0",
      status: "pending_processing",
      views: null,
      reach: null,
      likes: null,
      comments: null,
      shares: null,
      saves: null,
      totalInteractions: null,
      avgWatchTimeMs: null,
      totalWatchTimeMs: null,
      profileVisits: null,
      followsGained: null,
      metricStatus: {},
      rateLimit: {
        usagePercentMax: 5,
        estimatedTimeToRegainAccessMin: 0,
        shouldThrottle: false,
      },
      rawMetadata: { apiVersion: "v26.0" },
    };
  }
}
