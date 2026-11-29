import { appendFile, cp, mkdtemp, readdir, rm, stat, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import { UsagePricing } from "../electron/usage/pricing";
import type { EngineRequest } from "../electron/usage/roder-analytics";
import { UsageService, defaultUsageLogSources } from "../electron/usage/usage-service";

// Day boundaries are local; the fixture's expectations are written for UTC.
beforeAll(() => {
  process.env.TZ = "UTC";
});

const fixtures = join(__dirname, "fixtures", "usage");
const now = Date.parse("2026-11-22T12:00:00.000Z");
const pricing = new UsagePricing({
  source: "test",
  fetchedAt: "2026-11-01T00:00:00.000Z",
  models: [
    {
      id: "anthropic/claude-sonnet-4.5",
      pricing: {
        prompt: "0.000003",
        completion: "0.000015",
        input_cache_read: "0.0000003",
        input_cache_write: "0.00000375",
      },
    },
    { id: "anthropic/claude-opus-4.7", pricing: { prompt: "0.000005", completion: "0.000025" } },
    {
      id: "openai/gpt-5.1-codex",
      pricing: { prompt: "0.000001", completion: "0.00001", input_cache_read: "0.0000001" },
    },
    { id: "openai/gpt-6", pricing: { prompt: "0.000002", completion: "0.00001", input_cache_read: "0.0000002" } },
  ],
});

async function sandbox() {
  const root = await mkdtemp(join(tmpdir(), "roder-usage-service-"));
  await cp(fixtures, join(root, "logs"), { recursive: true });
  const options = {
    cacheDir: join(root, "cache"),
    logSources: [
      { id: "claude-code" as const, roots: [join(root, "logs", "claude", "projects")] },
      { id: "codex" as const, roots: [join(root, "logs", "codex", "sessions")] },
    ],
    pricing,
    now: () => now,
  };
  return { root, options };
}

test("the 7-day report totals both harnesses, counts a response two logs share once, and compares with the prior week", async () => {
  const { options } = await sandbox();
  const overview = await new UsageService(options).overview({ periodDays: 7 });

  expect(overview.since).toBe(Date.parse("2026-11-16T00:00:00.000Z"));
  expect(overview.summary).toEqual({
    inputTokens: 2410,
    outputTokens: 550,
    cacheReadTokens: 2000,
    cacheWriteTokens: 200,
    reasoningTokens: 150,
    // 0.0021 (sonnet) + 0.5 (logged) + 0.00364 + 0.00296 + 0.0015 (codex); one model is unpriced.
    costUsd: expect.closeTo(0.5102, 9),
    costStatus: "partial",
    recordCount: 6,
  });
  expect(overview.sessionCount).toBe(3);
  expect(overview.previousSummary).toMatchObject({
    inputTokens: 1000,
    outputTokens: 100,
    costUsd: expect.closeTo(0.0045, 9),
    costStatus: "known",
    recordCount: 1,
  });
  expect(overview.previousSessionCount).toBe(1);

  expect(overview.days.map((day) => [day.key, day.recordCount])).toEqual([
    ["2026-11-16", 0],
    ["2026-11-17", 0],
    ["2026-11-18", 0],
    ["2026-11-19", 0],
    ["2026-11-20", 4],
    ["2026-11-21", 2],
    ["2026-11-22", 0],
  ]);
  expect(overview.days[0]).toMatchObject({ costUsd: 0, costStatus: "known" });

  expect(overview.bySource.map((group) => [group.key, group.label, group.recordCount, group.costStatus])).toEqual([
    ["claude-code", "Claude Code", 3, "partial"],
    ["codex", "Codex", 3, "known"],
  ]);
  expect(overview.bySource[1]!.costUsd).toBeCloseTo(0.0081, 9);
  expect(overview.byModel.find((group) => group.key === "made-up-model-9")).toMatchObject({
    costUsd: null,
    costStatus: "unknown",
  });
  expect(overview.byProject.map((group) => [group.label, group.recordCount])).toEqual([
    ["alpha", 5],
    ["web", 1],
  ]);
  expect(overview.previousByProject.map((group) => group.label)).toEqual(["beta"]);

  expect(overview.sources).toEqual([
    { id: "roder", label: "Roder", detected: false, recordCount: 0, paths: [], warning: null },
    {
      id: "claude-code",
      label: "Claude Code",
      detected: true,
      recordCount: 4,
      paths: options.logSources[0]!.roots,
      warning: "0 usage files could not be read; 1 usage rows had no valid timestamp.",
    },
    { id: "codex", label: "Codex", detected: true, recordCount: 3, paths: options.logSources[1]!.roots, warning: null },
  ]);
});

test("the project filter keeps sessions inside the workspace's folders", async () => {
  const { options } = await sandbox();
  const folders: Record<string, string[]> = { alpha: ["/work/alpha"], beta: ["/work/beta"], empty: [] };
  const service = new UsageService({ ...options, resolveProjectPaths: async (id) => folders[id] ?? [] });

  const alpha = await service.overview({ periodDays: 7, workspaceId: "alpha" });
  expect(alpha.summary.recordCount).toBe(5);
  expect(alpha.bySource.map((group) => group.key)).toEqual(["claude-code", "codex"]);
  expect(alpha.previousSummary.recordCount).toBe(0);

  // /work/beta/packages/web is inside /work/beta; /work/alpha is not.
  const beta = await service.overview({ periodDays: 7, workspaceId: "beta" });
  expect(beta.summary).toMatchObject({ recordCount: 1, inputTokens: 300, costUsd: null, costStatus: "unknown" });
  expect(beta.previousSummary.recordCount).toBe(1);

  // A session started in a folder that contains the project counts toward it.
  const nested = new UsageService({ ...options, resolveProjectPaths: async () => ["/work/alpha/apps/site"] });
  expect((await nested.overview({ periodDays: 7, workspaceId: "nested" })).summary.recordCount).toBe(5);

  // A workspace without folders is not "all projects".
  const empty = await service.overview({ periodDays: 7, workspaceId: "empty" });
  expect(empty.summary).toMatchObject({ recordCount: 0, costUsd: 0 });
});

test("a longer period and a single day select by local day", async () => {
  const { options } = await sandbox();
  const service = new UsageService(options);

  const month = await service.overview({ periodDays: 30 });
  expect(month.summary.recordCount).toBe(7);
  expect(month.days).toHaveLength(30);
  expect(month.previousSummary.recordCount).toBe(0);

  const day = await service.overview({ periodDays: 7, day: "2026-11-21" });
  expect(day.summary).toMatchObject({ recordCount: 2, inputTokens: 310 });
  expect(day.days.map((entry) => entry.key)).toEqual(["2026-11-21"]);
  // The day before it.
  expect(day.previousSummary.recordCount).toBe(4);
});

test("sessions can be searched, filtered by source, sorted and paged", async () => {
  const { options } = await sandbox();
  const service = new UsageService(options);

  const byTokens = await service.sessions({ periodDays: 7 });
  expect(byTokens.total).toBe(3);
  expect(byTokens.rows.map((row) => [row.label, row.projectLabel, row.sourceIds])).toEqual([
    ["codex-session-1", "alpha", ["codex"]],
    ["claude-session-a", "alpha", ["claude-code"]],
    ["claude-session-b", "web", ["claude-code"]],
  ]);

  const byCost = await service.sessions({ periodDays: 7, sort: "cost" });
  expect(byCost.rows.map((row) => row.label)).toEqual(["claude-session-a", "codex-session-1", "claude-session-b"]);
  const byActivity = await service.sessions({ periodDays: 7, sort: "last-active" });
  expect(byActivity.rows.map((row) => row.label)).toEqual(["claude-session-b", "claude-session-a", "codex-session-1"]);

  expect((await service.sessions({ periodDays: 7, sourceId: "codex" })).rows.map((row) => row.label)).toEqual([
    "codex-session-1",
  ]);
  expect((await service.sessions({ periodDays: 7, query: "SESSION-B" })).total).toBe(1);

  const first = await service.sessions({ periodDays: 7, limit: 2 });
  expect([first.rows.length, first.nextOffset]).toEqual([2, 2]);
  const second = await service.sessions({ periodDays: 7, limit: 2, offset: 2 });
  expect([second.rows.length, second.nextOffset]).toEqual([1, null]);
});

test("a refresh reads only appended lines, and a new service starts from the saved scan", async () => {
  const { root, options } = await sandbox();
  const log = join(root, "logs", "claude", "projects", "-work-alpha", "claude-session-a.jsonl");
  const service = new UsageService(options);
  expect((await service.overview({ periodDays: 7 })).summary.recordCount).toBe(6);

  const appended = {
    type: "assistant",
    sessionId: "claude-session-a",
    cwd: "/work/alpha",
    requestId: "req_9",
    timestamp: "2026-11-22T08:00:00.000Z",
    message: { id: "msg_9", model: "claude-sonnet-4-5-20250929", usage: { input_tokens: 40, output_tokens: 4 } },
  };
  await appendFile(log, `${JSON.stringify(appended)}\n`);

  // Within a minute the last scan is reused, unless a refresh is asked for.
  expect((await service.overview({ periodDays: 7 })).summary.recordCount).toBe(6);
  const refreshed = await service.overview({ periodDays: 7, refresh: true });
  expect(refreshed.summary).toMatchObject({ recordCount: 7, inputTokens: 2450 });

  // The logs are never written: only the cache directory changes.
  const cacheFiles = await readdir(join(options.cacheDir, "files"));
  expect(cacheFiles).toHaveLength(3);

  // A new process reads its cache, then nothing from logs that did not change.
  const before = await stat(log);
  await utimes(log, before.atime, before.mtime);
  const restarted = await new UsageService(options).overview({ periodDays: 7 });
  expect(restarted.summary).toEqual(refreshed.summary);
  expect(restarted.sources[1]!.warning).toBe(refreshed.sources[1]!.warning);
});

test("usage from a pruned log stays in the report", async () => {
  const { root, options } = await sandbox();
  await new UsageService(options).overview({ periodDays: 7 });
  await rm(join(root, "logs", "codex"), { recursive: true });

  const overview = await new UsageService(options).overview({ periodDays: 7 });
  expect(overview.bySource.map((group) => [group.key, group.recordCount])).toEqual([
    ["claude-code", 3],
    ["codex", 3],
  ]);
  expect(overview.sources[2]).toMatchObject({ detected: false, recordCount: 3 });
});

test("Roder's engine analytics are read per day, model and thread, and past days are not asked for again", async () => {
  const { options } = await sandbox();
  const calls: { method: string; params: { group?: string; filter: Record<string, unknown> } }[] = [];
  const day20 = Date.parse("2026-11-20T00:00:00.000Z");
  const day22 = Date.parse("2026-11-22T00:00:00.000Z");
  const row = (group: string, promptTokens: number, completionTokens: number, cachedPromptTokens: number) => ({
    group,
    promptTokens,
    completionTokens,
    cachedPromptTokens,
    totalTokens: promptTokens + completionTokens,
    turnCount: 1,
  });
  const engineRequest: EngineRequest = async (method, params) => {
    const request = params as { group?: string; filter: Record<string, unknown> };
    calls.push({ method, params: request });
    if (method === "stats/sessions") {
      return {
        sessions: [
          { threadId: "thread-1", workspaceLabel: "/work/alpha" },
          { threadId: "thread-2", workspaceLabel: "a1b2c3" },
        ],
      };
    }
    const { sinceMs, model } = request.filter;
    if (request.group === "day") return { rows: [row("2026-11-20", 0, 0, 0), row("2026-11-22", 0, 0, 0)] };
    if (request.group === "model") {
      if (sinceMs === day20) return { rows: [row("gpt-6", 5000, 500, 4000), row("(unknown)", 70, 7, 0)] };
      if (sinceMs === day22) return { rows: [row("gpt-6", 900, 90, 0)] };
      return { rows: [] };
    }
    if (request.group === "session" && model === "gpt-6") {
      if (sinceMs === day20) return { rows: [row("thread-1", 3000, 300, 2500), row("thread-2", 2000, 200, 1500)] };
      if (sinceMs === day22) return { rows: [row("thread-1", 900, 90, 0)] };
    }
    return { rows: [] };
  };
  const service = new UsageService({ ...options, logSources: [], engineRequest });

  const overview = await service.overview({ periodDays: 7 });
  expect(overview.sources).toEqual([
    { id: "roder", label: "Roder", detected: true, recordCount: 4, paths: [], warning: null },
  ]);
  expect(overview.summary).toMatchObject({
    // Cached prompt tokens are part of the prompt, so they are not counted twice.
    inputTokens: 500 + 500 + 70 + 900,
    cacheReadTokens: 2500 + 1500,
    outputTokens: 300 + 200 + 7 + 90,
    recordCount: 4,
    costStatus: "partial",
  });
  expect(overview.sessionCount).toBe(3);
  expect(overview.days.map((day) => day.recordCount)).toEqual([0, 0, 0, 0, 3, 0, 1]);
  // A hashed workspace label is not a folder.
  expect(overview.byProject.map((group) => [group.label, group.recordCount])).toEqual([
    ["alpha", 2],
    ["Unknown project", 2],
  ]);
  const queriedDays = () =>
    calls.filter((call) => call.params.group === "model").map((call) => call.params.filter.sinceMs);
  // Only days that overlap a day the engine reported usage for.
  expect(queriedDays()).toEqual([day20, day22]);
  expect(calls.every((call) => call.method === "stats/tokens" || call.method === "stats/sessions")).toBe(true);

  // A refresh asks again only for days that can still change.
  calls.length = 0;
  await service.overview({ periodDays: 7, refresh: true });
  expect(queriedDays()).toEqual([day22]);
  expect(calls.filter((call) => call.method === "stats/sessions")).toHaveLength(0);

  // With the engine unavailable, the saved days are still reported, with a warning.
  const offline = new UsageService({
    ...options,
    logSources: [],
    engineRequest: async () => {
      throw new Error("engine stopped");
    },
  });
  const saved = await offline.overview({ periodDays: 7 });
  expect(saved.summary.recordCount).toBe(4);
  expect(saved.sources[0]!.warning).toContain("engine stopped");
});

test("the CLIs' own directory overrides choose where logs are read from", () => {
  expect(defaultUsageLogSources({}, "/home/me")).toEqual([
    { id: "claude-code", roots: ["/home/me/.config/claude/projects", "/home/me/.claude/projects"] },
    { id: "codex", roots: ["/home/me/.codex/sessions"] },
  ]);
  expect(defaultUsageLogSources({ CLAUDE_CONFIG_DIR: "/a:/b", CODEX_HOME: "/c" }, "/home/me")).toEqual([
    { id: "claude-code", roots: ["/a/projects", "/b/projects"] },
    { id: "codex", roots: ["/c/sessions"] },
  ]);
});
