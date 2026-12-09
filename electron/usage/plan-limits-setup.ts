import { readFile } from "node:fs/promises";
import type { PlanLimitWindow } from "../../src/types/usage";
import { findLatestCodexRateLimits, type RawRateWindow } from "../codex/codex-rate-limits";
import { codexSessionRoots, readClaudeLogin, readCodexLogin } from "./plan-credentials";
import {
  CLAUDE_USAGE_URL,
  CODEX_USAGE_URL,
  PlanLimitsService,
  codexPlanLabel,
  windowLabel,
  type CodexLogLimits,
  type UsageFetch,
} from "./plan-limits";

/** Log scans are reused for this long; they read the tails of up to 24 files. */
const logTtlMs = 60_000;

function logWindow(raw: RawRateWindow | null | undefined): PlanLimitWindow | null {
  if (!raw || typeof raw.used_percent !== "number") return null;
  const minutes = typeof raw.window_minutes === "number" ? raw.window_minutes : 0;
  return {
    label: windowLabel(minutes * 60),
    usedPercent: Math.min(100, Math.max(0, raw.used_percent)),
    resetsAt: typeof raw.resets_at === "number" ? raw.resets_at * 1000 : null,
  };
}

/** Codex's newest rate-limit reading from its own session logs. */
export function codexLogLimitsReader(roots: string[]): () => Promise<CodexLogLimits | null> {
  let cached: { at: number; value: CodexLogLimits | null } | null = null;
  return async () => {
    if (cached && Date.now() - cached.at < logTtlMs) return cached.value;
    const found = await findLatestCodexRateLimits(roots);
    const windows = [logWindow(found?.raw.primary), logWindow(found?.raw.secondary)].filter(
      (window): window is PlanLimitWindow => window !== null,
    );
    const value =
      found && windows.length
        ? { windows, plan: codexPlanLabel(found.planType), readAt: Date.parse(found.updatedAt) }
        : null;
    cached = { at: Date.now(), value };
    return value;
  };
}

/**
 * `RODER_DESKTOP_PLAN_LIMITS_FIXTURE` names a JSON file `{ "claude": <usage body>, "codex": <usage
 * body>, "claudePlan": "Max 20×", "claudeStatus": 401, "codexStatus": 503 }`. Its bodies (or
 * statuses, when set) stand in for both providers, so screenshots and end-to-end runs show plan
 * limits without reading a login or using the network. The file is read for every request, so a
 * run can change the replies while the app is open.
 */
function fixtureService(path: string, cacheFile: string | undefined): PlanLimitsService {
  const fixture = async () => JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
  const fetch: UsageFetch = async (url) => {
    const name = url === CLAUDE_USAGE_URL ? "claude" : url === CODEX_USAGE_URL ? "codex" : "";
    const replies = await fixture();
    const body = replies[name];
    const set = replies[`${name}Status`];
    const status = typeof set === "number" ? set : body === undefined ? 404 : 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: () => null },
      json: async () => body,
    };
  };
  return new PlanLimitsService({
    fetch,
    cacheFile,
    readClaudeLogin: async () => {
      const plan = (await fixture()).claudePlan;
      return { login: { token: "fixture", plan: typeof plan === "string" ? plan : null }, problem: null };
    },
    readCodexLogin: async () => ({ login: { token: "fixture" }, problem: null }),
  });
}

export function createPlanLimitsService(options: {
  cacheFile: string;
  env: NodeJS.ProcessEnv;
  home: string;
  platform: NodeJS.Platform;
}): PlanLimitsService {
  const fixture = options.env.RODER_DESKTOP_PLAN_LIMITS_FIXTURE?.trim();
  if (fixture) return fixtureService(fixture, undefined);
  const context = { env: options.env, home: options.home, platform: options.platform };
  return new PlanLimitsService({
    // Node's own fetch: no browser session, so no cookies or other state go with the request.
    fetch: (url, init) => globalThis.fetch(url, init),
    cacheFile: options.cacheFile,
    readClaudeLogin: () => readClaudeLogin(context),
    readCodexLogin: () => readCodexLogin(context),
    codexLogLimits: codexLogLimitsReader(codexSessionRoots(options.env, options.home)),
  });
}
