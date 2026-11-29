/** Shared contract between the main-process usage service and the Settings > Usage page. */

export type UsageSourceId = "roder" | "claude-code" | "codex";

export type UsageTokenCounts = {
  /** Uncached input. Cache reads and writes are counted separately, never twice. */
  inputTokens: number;
  /** Output without reasoning; reasoning is its own count. */
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
};

/** `known`: every record is priced. `partial`: some are. `unknown`: none are. */
export type UsageCostStatus = "known" | "partial" | "unknown";

export type UsageSummary = UsageTokenCounts & {
  /** Null when no record in the group could be priced; never a guessed zero. */
  costUsd: number | null;
  costStatus: UsageCostStatus;
  recordCount: number;
};

export type UsageGroup = UsageSummary & {
  key: string;
  label: string;
  startedAt: number | null;
  endedAt: number | null;
  sourceIds: UsageSourceId[];
  /** Sessions only: the project folder the session ran in. */
  projectLabel?: string | null;
};

export type UsageSourceStatus = {
  id: UsageSourceId;
  label: string;
  detected: boolean;
  recordCount: number;
  paths: string[];
  warning: string | null;
};

export type UsageOverview = {
  generatedAt: number;
  since: number;
  until: number;
  summary: UsageSummary;
  sessionCount: number;
  previousSummary: UsageSummary;
  previousSessionCount: number;
  /** One entry per local day in the window, including days without usage. */
  days: UsageGroup[];
  bySource: UsageGroup[];
  byModel: UsageGroup[];
  byProject: UsageGroup[];
  previousBySource: UsageGroup[];
  previousByModel: UsageGroup[];
  previousByProject: UsageGroup[];
  sources: UsageSourceStatus[];
  pricing: { source: string; fetchedAt: string };
};

export type UsageScope = {
  /** Number of local days ending today: 7, 30 or 90. */
  periodDays: number;
  /** A single local day (`YYYY-MM-DD`) that replaces the period. */
  day?: string | null;
  /** Workspace whose folders and worktrees limit the report; null for all projects. */
  workspaceId?: string | null;
};

export type UsageOverviewRequest = UsageScope & {
  /** Rescan the logs now instead of reusing a scan from the last minute. */
  refresh?: boolean;
};

export type UsageSessionSort = "tokens" | "cost" | "last-active";

export type UsageSessionsRequest = UsageScope & {
  query?: string;
  sourceId?: UsageSourceId | null;
  sort?: UsageSessionSort;
  offset?: number;
  limit?: number;
};

export type UsageSessionsPage = {
  rows: UsageGroup[];
  total: number;
  nextOffset: number | null;
};

export type PlanLimitProviderId = "claude-code" | "codex";

export type PlanLimitWindow = {
  /** "Session" (5 hours), "Weekly" or "Monthly". */
  label: string;
  /** 0 to 100. */
  usedPercent: number;
  resetsAt: number | null;
};

export type PlanLimitProvider = {
  id: PlanLimitProviderId;
  label: string;
  /** The subscription, for example "Max 20×" or "Plus"; null when unknown. */
  plan: string | null;
  windows: PlanLimitWindow[];
  /** `live`: asked from the provider. `log`: Codex's newest session log reading. */
  source: "live" | "log" | null;
  /** When the windows shown were read. */
  readAt: number | null;
  /** Why the live reading is missing or old (an expired login, a denied Keychain, a rate limit). */
  message: string | null;
};

export type PlanLimits = { providers: PlanLimitProvider[] };

export type PlanLimitsRequest = {
  /** Ask the providers now, unless they were asked in the last 30 seconds or are backing off. */
  refresh?: boolean;
};
