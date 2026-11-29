import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  claudeKeychainService,
  claudePlanLabel,
  readClaudeLogin,
  readCodexLogin,
  type LoginRead,
  type SecurityExec,
} from "../electron/usage/plan-credentials";
import {
  CLAUDE_USAGE_URL,
  CODEX_USAGE_URL,
  PlanLimitsService,
  claudeUsageWindows,
  codexPlanLabel,
  codexUsageReading,
  type CodexLogLimits,
  type UsageFetch,
} from "../electron/usage/plan-limits";

const start = Date.parse("2026-11-28T12:00:00.000Z");

const claudeBody = {
  five_hour: { utilization: 6, resets_at: "2026-11-28T15:00:00Z" },
  seven_day: { utilization: 35, resets_at: "2026-12-02T09:00:00Z" },
  extra_usage: { is_enabled: true },
};
const codexBody = {
  plan_type: "plus",
  rate_limit: {
    primary_window: { used_percent: 12, limit_window_seconds: 18_000, reset_at: 1_795_000_000 },
    secondary_window: { used_percent: 40, limit_window_seconds: 604_800, reset_at: 1_795_400_000 },
  },
};

type Reply = { status: number; body?: unknown; retryAfter?: string; throws?: Error; notJson?: boolean };
type Call = { url: string; headers: Record<string, string>; redirect: string };

function mockFetch(replies: Partial<Record<string, Reply | Reply[]>>) {
  const calls: Call[] = [];
  const fetch: UsageFetch = async (url, init) => {
    calls.push({ url, headers: init.headers, redirect: init.redirect });
    const queued = replies[url];
    const reply = Array.isArray(queued) ? (queued.length > 1 ? queued.shift()! : queued[0]!) : queued;
    if (!reply) throw new Error(`Unexpected request to ${url}`);
    if (reply.throws) throw reply.throws;
    return {
      ok: reply.status >= 200 && reply.status < 300,
      status: reply.status,
      headers: { get: (name: string) => (name.toLowerCase() === "retry-after" ? (reply.retryAfter ?? null) : null) },
      json: async () => {
        if (reply.notJson) throw new SyntaxError("Unexpected token <");
        return reply.body;
      },
    };
  };
  return { fetch, calls };
}

function clock() {
  let now = start;
  return { now: () => now, advance: (ms: number) => (now += ms) };
}

function login(token: string, extra: Partial<NonNullable<LoginRead["login"]>> = {}): LoginRead {
  return { login: { token, ...extra }, problem: null };
}

function service(options: {
  fetch: UsageFetch;
  claude?: () => Promise<LoginRead>;
  codex?: () => Promise<LoginRead>;
  codexLog?: CodexLogLimits | null;
  now?: () => number;
  cacheFile?: string;
}) {
  let claudeReads = 0;
  const instance = new PlanLimitsService({
    fetch: options.fetch,
    readClaudeLogin: () => {
      claudeReads += 1;
      return (options.claude ?? (async () => login("claude-token", { plan: "Max 20×" })))();
    },
    readCodexLogin: options.codex ?? (async () => login("codex-token", { accountId: "acct-1" })),
    codexLogLimits: async () => options.codexLog ?? null,
    now: options.now ?? (() => start),
    cacheFile: options.cacheFile,
  });
  return { instance, claudeReads: () => claudeReads };
}

function provider(limits: Awaited<ReturnType<PlanLimitsService["limits"]>>, id: "claude-code" | "codex") {
  return limits.providers.find((entry) => entry.id === id)!;
}

describe("PlanLimitsService", () => {
  test("reads Claude Code's 5-hour and weekly windows and Codex's live windows and plan", async () => {
    const { fetch, calls } = mockFetch({
      [CLAUDE_USAGE_URL]: { status: 200, body: claudeBody },
      [CODEX_USAGE_URL]: { status: 200, body: codexBody },
    });
    const { instance } = service({ fetch });

    const limits = await instance.limits({ refresh: true });

    expect(provider(limits, "claude-code")).toEqual({
      id: "claude-code",
      label: "Claude Code",
      plan: "Max 20×",
      windows: [
        { label: "Session", usedPercent: 6, resetsAt: Date.parse("2026-11-28T15:00:00Z") },
        { label: "Weekly", usedPercent: 35, resetsAt: Date.parse("2026-12-02T09:00:00Z") },
      ],
      source: "live",
      readAt: start,
      message: null,
    });
    expect(provider(limits, "codex")).toMatchObject({
      plan: "Plus",
      source: "live",
      windows: [
        { label: "Session", usedPercent: 12, resetsAt: 1_795_000_000_000 },
        { label: "Weekly", usedPercent: 40, resetsAt: 1_795_400_000_000 },
      ],
    });
    // Each login goes to its own provider only, and never follows a redirect.
    expect(calls.map((call) => call.url).sort()).toEqual([CLAUDE_USAGE_URL, CODEX_USAGE_URL]);
    const claude = calls.find((call) => call.url === CLAUDE_USAGE_URL)!;
    expect(claude.headers).toMatchObject({
      Authorization: "Bearer claude-token",
      "anthropic-beta": "oauth-2025-04-20",
    });
    const codex = calls.find((call) => call.url === CODEX_USAGE_URL)!;
    expect(codex.headers).toEqual({ Authorization: "Bearer codex-token", "chatgpt-account-id": "acct-1" });
    expect(calls.every((call) => call.redirect === "error")).toBe(true);
  });

  test("without refresh, shows what was read before and makes no request", async () => {
    const { fetch, calls } = mockFetch({});
    const { instance, claudeReads } = service({ fetch });
    const limits = await instance.limits({ refresh: false });
    expect(calls).toHaveLength(0);
    expect(claudeReads()).toBe(0);
    expect(provider(limits, "claude-code")).toMatchObject({ windows: [], source: null, message: null });
  });

  test("a denied Keychain says so, sends nothing, and is not asked again in a loop", async () => {
    const time = clock();
    const { fetch, calls } = mockFetch({ [CODEX_USAGE_URL]: { status: 200, body: codexBody } });
    const { instance, claudeReads } = service({
      fetch,
      now: time.now,
      claude: async () => ({ login: null, problem: "keychain-denied" }),
    });

    const first = await instance.limits({ refresh: true });
    expect(provider(first, "claude-code").message).toMatch(
      /^A Claude Code login exists, but macOS Keychain denied access to it — approve the prompt \(choose “Always Allow”\) to show its limits — retrying in 10m$/,
    );
    expect(calls.filter((call) => call.url === CLAUDE_USAGE_URL)).toHaveLength(0);

    for (const step of [31_000, 60_000, 120_000]) {
      time.advance(step);
      await instance.limits({ refresh: true });
    }
    expect(claudeReads()).toBe(1);

    time.advance(600_000);
    await instance.limits({ refresh: true });
    expect(claudeReads()).toBe(2);
  });

  test("a stale fallback file behind a denied Keychain reports the Keychain, not an expired session", async () => {
    const { fetch } = mockFetch({
      [CLAUDE_USAGE_URL]: { status: 401 },
      [CODEX_USAGE_URL]: { status: 200, body: codexBody },
    });
    const { instance } = service({
      fetch,
      claude: async () => ({ login: { token: "stale-file-token" }, problem: "keychain-denied" }),
    });
    const limits = await instance.limits({ refresh: true });
    expect(provider(limits, "claude-code").message).toMatch(/macOS Keychain denied access/);
  });

  test("a rejected token says to open the CLI, holds its backoff, and is asked again once the CLI refreshes it", async () => {
    const time = clock();
    let token = "expired-token";
    const { fetch, calls } = mockFetch({
      [CLAUDE_USAGE_URL]: [{ status: 401 }, { status: 200, body: claudeBody }],
      [CODEX_USAGE_URL]: { status: 200, body: codexBody },
    });
    const { instance } = service({ fetch, now: time.now, claude: async () => login(token) });

    const first = await instance.limits({ refresh: true });
    expect(provider(first, "claude-code").message).toBe(
      "Session expired — it refreshes the next time claude runs. Open Claude Code to refresh it.",
    );
    expect(provider(first, "claude-code").windows).toEqual([]);

    time.advance(60_000);
    await instance.limits({ refresh: true });
    expect(calls.filter((call) => call.url === CLAUDE_USAGE_URL)).toHaveLength(1);

    token = "refreshed-token";
    time.advance(60_000);
    const fixed = await instance.limits({ refresh: true });
    expect(calls.filter((call) => call.url === CLAUDE_USAGE_URL)).toHaveLength(2);
    expect(calls.filter((call) => call.url === CLAUDE_USAGE_URL).at(-1)?.headers.Authorization).toBe(
      "Bearer refreshed-token",
    );
    expect(provider(fixed, "claude-code")).toMatchObject({ message: null, source: "live" });
  });

  test("a 403 is a rejected token too", async () => {
    const { fetch } = mockFetch({
      [CLAUDE_USAGE_URL]: { status: 200, body: claudeBody },
      [CODEX_USAGE_URL]: { status: 403 },
    });
    const limits = await service({ fetch, codexLog: null }).instance.limits({ refresh: true });
    expect(provider(limits, "codex").message).toBe(
      "Session expired — it refreshes the next time codex runs. Open Codex to refresh it.",
    );
  });

  test("a malformed body is a format change, whether it is JSON without windows or not JSON", async () => {
    const { fetch } = mockFetch({
      [CLAUDE_USAGE_URL]: { status: 200, body: { extra_usage: {} } },
      [CODEX_USAGE_URL]: { status: 200, notJson: true },
    });
    const limits = await service({ fetch }).instance.limits({ refresh: true });
    expect(provider(limits, "claude-code").message).toBe("Usage format changed — update Roder Desktop");
    expect(provider(limits, "codex").message).toBe("Usage format changed — update Roder Desktop");
  });

  test("backs off: 30 seconds between attempts, Retry-After on a 429, and the last good reading stays", async () => {
    const time = clock();
    const { fetch, calls } = mockFetch({
      [CLAUDE_USAGE_URL]: [
        { status: 200, body: claudeBody },
        { status: 429, retryAfter: "120" },
        { status: 200, body: { ...claudeBody, five_hour: { utilization: 50, resets_at: null } } },
      ],
      [CODEX_USAGE_URL]: { status: 200, body: codexBody },
    });
    const { instance } = service({ fetch, now: time.now });
    const claudeCalls = () => calls.filter((call) => call.url === CLAUDE_USAGE_URL).length;

    await instance.limits({ refresh: true });
    time.advance(10_000);
    await Promise.all([instance.limits({ refresh: true }), instance.limits({ refresh: true })]);
    expect(claudeCalls()).toBe(1);

    time.advance(30_000);
    const limited = await instance.limits({ refresh: true });
    expect(claudeCalls()).toBe(2);
    expect(provider(limited, "claude-code")).toMatchObject({
      message: "Rate limited by Anthropic — retrying in 2m",
      source: "live",
      readAt: start,
    });
    expect(provider(limited, "claude-code").windows[0]?.usedPercent).toBe(6);

    time.advance(60_000);
    await instance.limits({ refresh: true });
    expect(claudeCalls()).toBe(2);

    time.advance(61_000);
    const recovered = await instance.limits({ refresh: true });
    expect(claudeCalls()).toBe(3);
    expect(provider(recovered, "claude-code")).toMatchObject({ message: null });
    expect(provider(recovered, "claude-code").windows[0]?.usedPercent).toBe(50);
  });

  test("a network failure or outage is reported with its retry time", async () => {
    const timeout = Object.assign(new Error("timed out"), { name: "TimeoutError" });
    const { fetch } = mockFetch({
      [CLAUDE_USAGE_URL]: { status: 0, throws: timeout },
      [CODEX_USAGE_URL]: { status: 503 },
    });
    const limits = await service({ fetch }).instance.limits({ refresh: true });
    expect(provider(limits, "claude-code").message).toBe("Anthropic didn't respond — retrying in 30s");
    expect(provider(limits, "codex").message).toBe("OpenAI is having trouble (503) — retrying in 1m");
  });

  test("Codex falls back to its session-log reading when the live call fails", async () => {
    const log: CodexLogLimits = {
      windows: [{ label: "Session", usedPercent: 70, resetsAt: null }],
      plan: "Pro",
      readAt: start - 3_600_000,
    };
    const { fetch } = mockFetch({
      [CLAUDE_USAGE_URL]: { status: 200, body: claudeBody },
      [CODEX_USAGE_URL]: { status: 500 },
    });
    const limits = await service({ fetch, codexLog: log }).instance.limits({ refresh: true });
    expect(provider(limits, "codex")).toMatchObject({
      source: "log",
      plan: "Pro",
      windows: log.windows,
      readAt: log.readAt,
      message: "OpenAI is having trouble (500) — retrying in 1m",
    });
  });

  test("a Codex API-key login has no plan windows and is not sent anywhere", async () => {
    const { fetch, calls } = mockFetch({ [CLAUDE_USAGE_URL]: { status: 200, body: claudeBody } });
    const limits = await service({
      fetch,
      codex: async () => ({ login: null, problem: "api-key" }),
    }).instance.limits({ refresh: true });
    expect(provider(limits, "codex").message).toBe("API keys have no plan usage");
    expect(calls.map((call) => call.url)).toEqual([CLAUDE_USAGE_URL]);
  });

  test("keeps readings across launches without ever saving a token", async () => {
    const cacheFile = join(await mkdtemp(join(tmpdir(), "plan-limits-")), "plan-limits.json");
    const { fetch } = mockFetch({
      [CLAUDE_USAGE_URL]: { status: 200, body: claudeBody },
      [CODEX_USAGE_URL]: { status: 401 },
    });
    await service({ fetch, cacheFile }).instance.limits({ refresh: true });

    const saved = await readFile(cacheFile, "utf8");
    expect(saved).not.toContain("claude-token");
    expect(saved).not.toContain("codex-token");
    expect(saved).not.toContain("acct-1");

    const relaunched = await service({ fetch: mockFetch({}).fetch, cacheFile }).instance.limits({ refresh: false });
    expect(provider(relaunched, "claude-code")).toMatchObject({ source: "live", readAt: start });
    expect(provider(relaunched, "codex").message).toMatch(/^Session expired/);
  });
});

describe("usage bodies", () => {
  test("Claude needs at least one window with a utilization", () => {
    expect(claudeUsageWindows({ five_hour: {} })).toBeNull();
    expect(claudeUsageWindows(null)).toBeNull();
    expect(claudeUsageWindows({ seven_day: { utilization: 140 } })).toEqual([
      { label: "Weekly", usedPercent: 100, resetsAt: null },
    ]);
  });

  test("Codex labels a 30-day window Monthly and takes the plan from the body", () => {
    expect(
      codexUsageReading({
        plan_type: "free",
        rate_limit: { primary_window: { used_percent: 3, limit_window_seconds: 2_592_000 } },
      }),
    ).toEqual({ windows: [{ label: "Monthly", usedPercent: 3, resetsAt: null }], plan: "Free" });
    expect(codexUsageReading({ rate_limit: {} })).toBeNull();
    expect(codexPlanLabel("self_serve_business")).toBe("Self serve business");
    expect(codexPlanLabel("  ")).toBeNull();
  });
});

describe("reading the CLI logins", () => {
  const claudeBlob = (token: string) =>
    JSON.stringify({
      claudeAiOauth: { accessToken: token, subscriptionType: "max", rateLimitTier: "default_claude_max_20x" },
    });

  function keychain(options: { exists: boolean; secret?: string | null }) {
    const calls: string[][] = [];
    const security: SecurityExec = async (args) => {
      calls.push(args);
      if (!args.includes("-w")) return { ok: options.exists, stdout: "" };
      return options.secret == null ? { ok: false, stdout: "" } : { ok: true, stdout: `${options.secret}\n` };
    };
    return { security, calls };
  }

  const files = (entries: Record<string, string>) => async (path: string) => entries[path] ?? null;

  test("on macOS the Keychain wins over a stale credentials file", async () => {
    const { security, calls } = keychain({ exists: true, secret: claudeBlob("keychain-token") });
    const read = await readClaudeLogin({
      env: { USER: "pat" },
      home: "/Users/pat",
      platform: "darwin",
      security,
      readText: files({ "/Users/pat/.claude/.credentials.json": claudeBlob("stale-file-token") }),
    });
    expect(read).toEqual({ login: { token: "keychain-token", plan: "Max 20×" }, problem: null });
    expect(calls).toEqual([
      ["find-generic-password", "-s", "Claude Code-credentials"],
      ["find-generic-password", "-a", "pat", "-s", "Claude Code-credentials", "-w"],
    ]);
  });

  test("without a Keychain item the file is used, with no warning", async () => {
    const { security } = keychain({ exists: false });
    const read = await readClaudeLogin({
      env: {},
      home: "/Users/pat",
      platform: "darwin",
      security,
      readText: files({ "/Users/pat/.claude/.credentials.json": claudeBlob("file-token") }),
    });
    expect(read).toEqual({ login: { token: "file-token", plan: "Max 20×" }, problem: null });
  });

  test("a denied Keychain falls back to the file and keeps the warning", async () => {
    const { security } = keychain({ exists: true, secret: null });
    const withFile = await readClaudeLogin({
      env: {},
      home: "/Users/pat",
      platform: "darwin",
      security,
      readText: files({ "/Users/pat/.claude/.credentials.json": claudeBlob("file-token") }),
    });
    expect(withFile).toEqual({ login: { token: "file-token", plan: "Max 20×" }, problem: "keychain-denied" });
    const withoutFile = await readClaudeLogin({
      env: {},
      home: "/Users/pat",
      platform: "darwin",
      security,
      readText: files({}),
    });
    expect(withoutFile).toEqual({ login: null, problem: "keychain-denied" });
  });

  test("CLAUDE_CONFIG_DIR moves the file and suffixes the Keychain service", async () => {
    const { security, calls } = keychain({ exists: false });
    const read = await readClaudeLogin({
      env: { CLAUDE_CONFIG_DIR: "/work/claude" },
      home: "/Users/pat",
      platform: "darwin",
      security,
      readText: files({ "/work/claude/.credentials.json": claudeBlob("moved-token") }),
    });
    expect(read.login?.token).toBe("moved-token");
    expect(calls[0]).toEqual(["find-generic-password", "-s", claudeKeychainService("/work/claude")]);
    expect(claudeKeychainService("/work/claude")).toMatch(/^Claude Code-credentials-[0-9a-f]{8}$/);
  });

  test("other platforms read only the file", async () => {
    const { security, calls } = keychain({ exists: true, secret: claudeBlob("keychain-token") });
    const read = await readClaudeLogin({
      env: {},
      home: "/home/pat",
      platform: "linux",
      security,
      readText: files({ "/home/pat/.claude/.credentials.json": claudeBlob("file-token") }),
    });
    expect(read.login?.token).toBe("file-token");
    expect(calls).toEqual([]);
  });

  test("Codex reads its ChatGPT token and account from auth.json, honouring CODEX_HOME", async () => {
    const auth = JSON.stringify({ tokens: { access_token: "codex-token", account_id: "acct-1" } });
    expect(
      await readCodexLogin({
        env: {},
        home: "/Users/pat",
        platform: "darwin",
        readText: files({ "/Users/pat/.codex/auth.json": auth }),
      }),
    ).toEqual({ login: { token: "codex-token", accountId: "acct-1" }, problem: null });
    expect(
      await readCodexLogin({
        env: { CODEX_HOME: "/work/codex" },
        home: "/Users/pat",
        platform: "darwin",
        readText: files({ "/work/codex/auth.json": JSON.stringify({ OPENAI_API_KEY: "sk-x" }) }),
      }),
    ).toEqual({ login: null, problem: "api-key" });
  });

  test("Claude's plan comes from its subscription and tier", () => {
    expect(claudePlanLabel("max", "default_claude_max_5x")).toBe("Max 5×");
    expect(claudePlanLabel("pro", null)).toBe("Pro");
    expect(claudePlanLabel(null, null)).toBeNull();
  });
});
