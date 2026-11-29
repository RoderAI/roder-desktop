import { localDays, type UsageDay } from "./aggregate";
import { count, recordId, text, type UsageRecord } from "./records";

export type EngineRequest = (method: string, params: unknown) => Promise<unknown>;

type TokenRow = { group: string; promptTokens: number; completionTokens: number; cachedPromptTokens: number };

/** One model's use by one thread on one local day. A null thread is usage the engine could not attribute. */
type RoderDayRow = { model: string; threadId: string | null; prompt: number; completion: number; cached: number };

/** Saved between runs. A day that ended more than a day ago is final and is not asked for again. */
export type RoderAnalyticsCache = {
  days: Record<string, { final: boolean; rows: RoderDayRow[] }>;
  /** Thread id to the workspace folder the engine recorded for it. */
  workspaces: Record<string, string | null>;
};

export function emptyRoderAnalyticsCache(): RoderAnalyticsCache {
  return { days: {}, workspaces: {} };
}

/** The engine caps every listing at this many rows. */
const engineRowLimit = 1000;
const unknownGroup = "(unknown)";
const dayMs = 24 * 60 * 60 * 1000;

async function tokenRows(request: EngineRequest, group: string, filter: Record<string, unknown>): Promise<TokenRow[]> {
  const result = (await request("stats/tokens", { group, filter: { ...filter, limit: engineRowLimit } })) as {
    rows?: Partial<TokenRow>[];
  } | null;
  return (result?.rows ?? []).map((row) => ({
    group: String(row.group ?? unknownGroup),
    promptTokens: count(row.promptTokens),
    completionTokens: count(row.completionTokens),
    cachedPromptTokens: count(row.cachedPromptTokens),
  }));
}

async function readDay(request: EngineRequest, day: UsageDay): Promise<RoderDayRow[]> {
  const window = { sinceMs: day.start, untilMs: day.end };
  const rows: RoderDayRow[] = [];
  for (const model of await tokenRows(request, "model", window)) {
    const known = model.group !== unknownGroup;
    const threads = known ? await tokenRows(request, "session", { ...window, model: model.group }) : [];
    const rest = { prompt: model.promptTokens, completion: model.completionTokens, cached: model.cachedPromptTokens };
    for (const thread of threads) {
      rows.push({
        model: model.group,
        threadId: thread.group,
        prompt: thread.promptTokens,
        completion: thread.completionTokens,
        cached: thread.cachedPromptTokens,
      });
      rest.prompt -= thread.promptTokens;
      rest.completion -= thread.completionTokens;
      rest.cached -= thread.cachedPromptTokens;
    }
    // Usage the per-thread listing did not return (no model recorded, or more threads than the
    // engine lists) still counts toward the day.
    if (rest.prompt > 0 || rest.completion > 0) {
      rows.push({
        model: known ? model.group : "unknown",
        threadId: null,
        prompt: Math.max(0, rest.prompt),
        completion: Math.max(0, rest.completion),
        cached: Math.max(0, rest.cached),
      });
    }
  }
  return rows;
}

/**
 * Brings `cache` up to date from the engine's local analytics (`stats/tokens`, `stats/sessions`).
 * The engine groups by one dimension at a time, so each local day is asked for by model and then
 * by thread. Past days stay in `cache`, so a refresh asks only for today and yesterday.
 */
export async function refreshRoderAnalytics(
  request: EngineRequest,
  cache: RoderAnalyticsCache,
  now: number,
  retentionDays: number,
): Promise<void> {
  const days = localDays(now - retentionDays * dayMs, now + 1);
  const pending = days.filter((day) => !cache.days[day.key]?.final);
  if (pending.length) {
    // The engine's days are UTC. A local day can only have usage if a UTC day it overlaps does.
    const active = new Set(
      (await tokenRows(request, "day", { sinceMs: pending[0]!.start, untilMs: now + 1 })).map((row) => row.group),
    );
    const utcDay = (time: number) => new Date(time).toISOString().slice(0, 10);
    for (const day of pending) {
      const mayHaveUsage = active.has(utcDay(day.start)) || active.has(utcDay(day.end - 1));
      cache.days[day.key] = {
        final: day.end <= now - dayMs,
        rows: mayHaveUsage ? await readDay(request, day) : [],
      };
    }
  }
  const known = new Set(days.map((day) => day.key));
  for (const key of Object.keys(cache.days)) if (!known.has(key)) delete cache.days[key];

  const threadIds = new Set<string>();
  for (const day of Object.values(cache.days)) {
    for (const row of day.rows) if (row.threadId !== null) threadIds.add(row.threadId);
  }
  if ([...threadIds].some((threadId) => !(threadId in cache.workspaces))) {
    const result = (await request("stats/sessions", {
      filter: { sinceMs: days[0]!.start, limit: engineRowLimit },
    })) as { sessions?: { threadId?: unknown; workspaceLabel?: unknown }[] } | null;
    for (const session of result?.sessions ?? []) {
      const threadId = text(session.threadId);
      if (threadId) cache.workspaces[threadId] = text(session.workspaceLabel);
    }
    // A thread the engine did not list has no known folder; it is not asked for again.
    for (const threadId of threadIds) cache.workspaces[threadId] ??= null;
  }
  for (const threadId of Object.keys(cache.workspaces)) if (!threadIds.has(threadId)) delete cache.workspaces[threadId];
}

/**
 * Roder's usage as records, from what `refreshRoderAnalytics` saved.
 *
 * Limits: a day's usage carries the day's date, not a time. The engine reports prompt,
 * completion and cached-prompt tokens, so cache writes and reasoning are not separated.
 */
export function roderAnalyticsRecords(cache: RoderAnalyticsCache, now: number, retentionDays: number): UsageRecord[] {
  const records: UsageRecord[] = [];
  for (const day of localDays(now - retentionDays * dayMs, now + 1)) {
    for (const row of cache.days[day.key]?.rows ?? []) {
      const cached = Math.min(row.cached, row.prompt);
      const workspace = row.threadId === null ? null : (cache.workspaces[row.threadId] ?? null);
      records.push({
        id: recordId("roder", `${day.key}:${row.model}:${row.threadId ?? ""}`),
        sourceId: "roder",
        model: row.model,
        sessionId: row.threadId,
        // A hashed or basename-only workspace label is not a folder and cannot match a project.
        projectPath: workspace && /^([/\\]|[a-z]:[/\\])/i.test(workspace) ? workspace : null,
        at: Math.min(day.start + dayMs / 2, now),
        inputTokens: row.prompt - cached,
        outputTokens: row.completion,
        cacheReadTokens: cached,
        cacheWriteTokens: 0,
        reasoningTokens: 0,
        loggedCostUsd: null,
      });
    }
  }
  return records;
}
