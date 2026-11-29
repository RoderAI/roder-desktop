import type {
  UsageGroup,
  UsageOverview,
  UsageScope,
  UsageSessionsPage,
  UsageSessionsRequest,
  UsageSourceId,
  UsageSourceStatus,
  UsageSummary,
} from "../../src/types/usage";
import type { UsagePricing } from "./pricing";
import { SOURCE_LABELS, totalTokens, type UsageRecord } from "./records";

/** Records at `since <= at < until`, in `projectPaths` when it is set. */
export type UsageSelection = {
  since: number;
  until: number;
  /** An empty list is a project with no folders, not every project. */
  projectPaths: string[] | null;
};

export type UsageDay = { key: string; start: number; end: number };

export type UsageWindow = { current: UsageSelection; previous: UsageSelection; days: UsageDay[] };

function dayKey(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Local midnight `offsetDays` after the day containing `time`. Calendar math, so DST-safe. */
export function localDayStart(time: number, offsetDays = 0): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offsetDays).getTime();
}

/** The local days that overlap `since <= t < until`, oldest first. */
export function localDays(since: number, until: number): UsageDay[] {
  const days: UsageDay[] = [];
  for (let start = localDayStart(since); start < until;) {
    const end = localDayStart(start, 1);
    days.push({ key: dayKey(new Date(start)), start, end });
    start = end;
  }
  return days;
}

/**
 * The report window and the equally long window before it. A period is the last `periodDays`
 * local days up to now, so "7D" is today and the six days before it. The prior window has the
 * same length and ends where the period starts, so a part-day today is compared with a part-day.
 */
export function usageWindow(scope: UsageScope, now: number, projectPaths: string[] | null): UsageWindow {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(scope.day ?? "");
  let since: number;
  let until: number;
  let previousSince: number;
  if (day) {
    since = new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])).getTime();
    until = localDayStart(since, 1);
    previousSince = localDayStart(since, -1);
  } else {
    const periodDays = Math.min(90, Math.max(1, Math.floor(scope.periodDays) || 7));
    since = localDayStart(now, 1 - periodDays);
    until = now + 1;
    previousSince = since - (until - since);
  }
  return {
    current: { since, until, projectPaths },
    previous: { since: previousSince, until: since, projectPaths },
    days: localDays(since, until),
  };
}

function normalizePath(path: string): string {
  const normalized = path.replaceAll("\\", "/").replace(/\/+$/, "");
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

/** True when `path` is `root` or inside it. */
export function pathIsInside(root: string, path: string): boolean {
  const base = normalizePath(root);
  const candidate = normalizePath(path);
  return base !== "" && (candidate === base || candidate.startsWith(`${base}/`));
}

/**
 * A session belongs to a project when it ran in one of the project's folders, below one, or in
 * a folder that contains one (an agent started in the parent of a checkout).
 */
function pathMatchesProject(root: string, path: string): boolean {
  return pathIsInside(root, path) || pathIsInside(path, root);
}

function selector(selection: UsageSelection): (record: UsageRecord) => boolean {
  const projectCache = new Map<string | null, boolean>();
  const inProject = (path: string | null): boolean => {
    if (!selection.projectPaths) return true;
    let known = projectCache.get(path);
    if (known === undefined) {
      known = path !== null && selection.projectPaths.some((root) => pathMatchesProject(root, path));
      projectCache.set(path, known);
    }
    return known;
  };
  return (record) => record.at >= selection.since && record.at < selection.until && inProject(record.projectPath);
}

function emptySummary(): UsageSummary {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
    costUsd: null,
    costStatus: "known",
    recordCount: 0,
  };
}

export function recordCost(record: UsageRecord, pricing: UsagePricing): number | null {
  return record.loggedCostUsd ?? pricing.estimate(record.model, record);
}

function summarize(records: UsageRecord[], pricing: UsagePricing): UsageSummary {
  const summary = emptySummary();
  let priced = 0;
  let cost = 0;
  for (const record of records) {
    summary.inputTokens += record.inputTokens;
    summary.outputTokens += record.outputTokens;
    summary.cacheReadTokens += record.cacheReadTokens;
    summary.cacheWriteTokens += record.cacheWriteTokens;
    summary.reasoningTokens += record.reasoningTokens;
    const value = recordCost(record, pricing);
    if (value !== null) {
      cost += value;
      priced += 1;
    }
  }
  summary.recordCount = records.length;
  // No usage costs nothing; usage without a published rate has no known cost.
  summary.costUsd = records.length === 0 ? 0 : priced > 0 ? cost : null;
  summary.costStatus = priced === records.length ? "known" : priced === 0 ? "unknown" : "partial";
  return summary;
}

function group(
  records: UsageRecord[],
  pricing: UsagePricing,
  keyOf: (record: UsageRecord) => string,
  labelOf: (record: UsageRecord) => string,
): UsageGroup[] {
  const buckets = new Map<string, UsageRecord[]>();
  for (const record of records) {
    const key = keyOf(record);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(record);
    else buckets.set(key, [record]);
  }
  const groups = [...buckets].map(([key, rows]): UsageGroup => {
    let startedAt = Infinity;
    let endedAt = -Infinity;
    const sourceIds = new Set<UsageSourceId>();
    for (const row of rows) {
      startedAt = Math.min(startedAt, row.at);
      endedAt = Math.max(endedAt, row.at);
      sourceIds.add(row.sourceId);
    }
    return {
      key,
      label: labelOf(rows[0]!),
      startedAt,
      endedAt,
      sourceIds: [...sourceIds].sort(),
      ...summarize(rows, pricing),
    };
  });
  return groups.sort((a, b) => a.startedAt! - b.startedAt! || a.label.localeCompare(b.label));
}

function projectLabel(path: string | null): string {
  return path?.replaceAll("\\", "/").replace(/\/+$/, "").split("/").at(-1) || "Unknown project";
}

const sessionKey = (record: UsageRecord) => `${record.sourceId}:${record.sessionId ?? `record-${record.id}`}`;

function sessions(records: UsageRecord[], pricing: UsagePricing): UsageGroup[] {
  const firstRecords = new Map<string, UsageRecord>();
  for (const record of records) {
    const key = sessionKey(record);
    if (!firstRecords.has(key)) firstRecords.set(key, record);
  }
  return group(
    records,
    pricing,
    sessionKey,
    (record) => record.sessionId ?? `${SOURCE_LABELS[record.sourceId]} ${record.model}`,
  ).map((entry) => {
    const path = firstRecords.get(entry.key)?.projectPath ?? null;
    return { ...entry, projectLabel: path ? projectLabel(path) : null };
  });
}

function countSessions(records: UsageRecord[]): number {
  const keys = new Set<string>();
  for (const record of records) keys.add(sessionKey(record));
  return keys.size;
}

const bySource = (records: UsageRecord[], pricing: UsagePricing) =>
  group(
    records,
    pricing,
    (record) => record.sourceId,
    (record) => SOURCE_LABELS[record.sourceId],
  );
const byModel = (records: UsageRecord[], pricing: UsagePricing) =>
  group(
    records,
    pricing,
    (record) => record.model,
    (record) => record.model,
  );
const byProject = (records: UsageRecord[], pricing: UsagePricing) =>
  group(
    records,
    pricing,
    (record) => record.projectPath ?? "unknown",
    (record) => projectLabel(record.projectPath),
  );

function byDay(records: UsageRecord[], days: UsageDay[], pricing: UsagePricing): UsageGroup[] {
  const buckets: UsageRecord[][] = days.map(() => []);
  for (const record of records) {
    // Days are contiguous and sorted, so the day is found by bisection.
    let low = 0;
    let high = days.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (days[middle]!.start <= record.at) low = middle;
      else high = middle - 1;
    }
    buckets[low]?.push(record);
  }
  return days.map((day, index) => {
    const rows = buckets[index]!;
    const sourceIds = [...new Set(rows.map((row) => row.sourceId))].sort();
    return {
      key: day.key,
      label: day.key,
      startedAt: day.start,
      endedAt: day.end,
      sourceIds,
      ...summarize(rows, pricing),
    };
  });
}

export function usageOverview(
  records: UsageRecord[],
  sources: UsageSourceStatus[],
  pricing: UsagePricing,
  window: UsageWindow,
  now: number,
): UsageOverview {
  const current = records.filter(selector(window.current));
  const previous = records.filter(selector(window.previous));
  return {
    generatedAt: now,
    since: window.current.since,
    until: window.current.until,
    summary: summarize(current, pricing),
    sessionCount: countSessions(current),
    previousSummary: summarize(previous, pricing),
    previousSessionCount: countSessions(previous),
    days: byDay(current, window.days, pricing),
    bySource: bySource(current, pricing),
    byModel: byModel(current, pricing),
    byProject: byProject(current, pricing),
    previousBySource: bySource(previous, pricing),
    previousByModel: byModel(previous, pricing),
    previousByProject: byProject(previous, pricing),
    sources,
    pricing: { source: pricing.snapshot.source, fetchedAt: pricing.snapshot.fetchedAt },
  };
}

export function usageSessionsPage(
  records: UsageRecord[],
  pricing: UsagePricing,
  selection: UsageSelection,
  request: Pick<UsageSessionsRequest, "query" | "sourceId" | "sort" | "offset" | "limit">,
): UsageSessionsPage {
  const selected = selector(selection);
  const needle = (request.query ?? "").trim().toLowerCase();
  const rows = sessions(
    records.filter((record) => selected(record) && (!request.sourceId || record.sourceId === request.sourceId)),
    pricing,
  ).filter(
    (entry) =>
      !needle ||
      entry.label.toLowerCase().includes(needle) ||
      (entry.projectLabel ?? "").toLowerCase().includes(needle),
  );
  const sort = request.sort ?? "tokens";
  rows.sort(
    (a, b) =>
      (sort === "cost"
        ? (b.costUsd ?? 0) - (a.costUsd ?? 0)
        : sort === "last-active"
          ? (b.endedAt ?? 0) - (a.endedAt ?? 0)
          : totalTokens(b) - totalTokens(a)) || a.key.localeCompare(b.key),
  );
  const total = rows.length;
  const offset = Math.min(Math.max(0, Math.floor(request.offset ?? 0)), total);
  const limit = Math.min(100, Math.max(1, Math.floor(request.limit ?? 10)));
  const end = Math.min(total, offset + limit);
  return { rows: rows.slice(offset, end), total, nextOffset: end < total ? end : null };
}
