import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type {
  PlanLimitProvider,
  PlanLimitProviderId,
  PlanLimits,
  PlanLimitsRequest,
  PlanLimitWindow,
} from "../../src/types/usage";
import type { LoginRead } from "./plan-credentials";

/**
 * The only two requests the Usage page makes. Each sends the CLI's own login to its own
 * provider and receives that account's plan windows; no usage record is ever sent.
 */
export const CLAUDE_USAGE_URL = "https://api.anthropic.com/api/oauth/usage";
export const CODEX_USAGE_URL = "https://chatgpt.com/backend-api/wham/usage";

/** A refresh asks a provider again only when its last attempt is older than this. */
export const MIN_INTERVAL_MS = 30_000;
const requestTimeoutMs = 8_000;
const cacheVersion = 1;

export type UsageFetch = (
  url: string,
  init: { method: "GET"; headers: Record<string, string>; signal: AbortSignal; redirect: "error" },
) => Promise<{ ok: boolean; status: number; headers: { get(name: string): string | null }; json(): Promise<unknown> }>;

/** Why a reading produced no windows. It decides the backoff and the message on the page. */
export type ProbeError =
  /** 401 or 403: the token was rejected. Asked again early once the CLI has a new token. */
  | { kind: "unauthorized"; status: number }
  | { kind: "rate-limited"; retryAfterSecs: number | null }
  | { kind: "http"; status: number; retryAfterSecs: number | null }
  | { kind: "network"; timeout: boolean }
  /** A 2xx without the windows this reads. */
  | { kind: "schema" }
  | { kind: "no-login" }
  | { kind: "api-key" }
  /** Not asked again before its backoff ends, so a denied Keychain is not asked in a loop. */
  | { kind: "keychain-denied" }
  | { kind: "keychain-unreadable" };

type Reading = { windows: PlanLimitWindow[]; plan: string | null };

type Entry = {
  /** The last successful reading, kept through later failures. */
  usage: Reading | null;
  fetchedAt: number | null;
  error: ProbeError | null;
  checkedAt: number;
  retryAt: number | null;
};

export type CodexLogLimits = { windows: PlanLimitWindow[]; plan: string | null; readAt: number };

export type PlanLimitsOptions = {
  fetch: UsageFetch;
  readClaudeLogin: () => Promise<LoginRead>;
  readCodexLogin: () => Promise<LoginRead>;
  /** Codex's newest session-log reading, shown when the live one is missing or older. */
  codexLogLimits?: () => Promise<CodexLogLimits | null>;
  /** Where readings are kept between launches. Never holds a token. */
  cacheFile?: string;
  now?: () => number;
};

const providers: { id: PlanLimitProviderId; label: string; vendor: string; cli: string }[] = [
  { id: "claude-code", label: "Claude Code", vendor: "Anthropic", cli: "claude" },
  { id: "codex", label: "Codex", vendor: "OpenAI", cli: "codex" },
];

/** How long to leave a provider alone after a failure. A server's Retry-After wins, clamped. */
export function backoffMs(error: ProbeError): number {
  const clamp = (seconds: number, max: number) => Math.min(max, Math.max(30, seconds)) * 1000;
  switch (error.kind) {
    case "rate-limited":
      return clamp(error.retryAfterSecs ?? 300, 3600);
    case "http":
      // A 4xx other than 401/403/429 means the request itself is wrong; soon will not help.
      return error.status >= 500 ? clamp(error.retryAfterSecs ?? 60, 1800) : 900_000;
    case "schema":
      return 900_000;
    case "network":
      return 30_000;
    default:
      return 600_000;
  }
}

/** Errors about one login: a new login (the CLI refreshed, or the user signed in again) lifts them. */
function aboutLogin(error: ProbeError | null): boolean {
  return error?.kind === "unauthorized" || error?.kind === "no-login" || error?.kind === "api-key";
}

/** "45s", "2m", "3h". */
function shortDuration(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.ceil(seconds / 60)}m`;
  return `${Math.ceil(seconds / 3600)}h`;
}

export function planLimitMessage(id: PlanLimitProviderId, entry: Entry, now: number): string | null {
  const error = entry.error;
  if (!error) return null;
  const { vendor, cli, label } = providers.find((provider) => provider.id === id)!;
  const retry = entry.retryAt && entry.retryAt > now ? ` — retrying in ${shortDuration(entry.retryAt - now)}` : "";
  switch (error.kind) {
    case "rate-limited":
      return `Rate limited by ${vendor}${retry}`;
    case "unauthorized":
      // The CLI owns the token and refreshes it; it has not yet.
      return `Session expired — it refreshes the next time ${cli} runs. Open ${label} to refresh it.`;
    case "http":
      return error.status >= 500
        ? `${vendor} is having trouble (${error.status})${retry}`
        : `Usage check failed (${error.status})`;
    case "network":
      return error.timeout ? `${vendor} didn't respond${retry}` : `Couldn't reach ${vendor}${retry}`;
    case "schema":
      return "Usage format changed — update Roder Desktop";
    case "no-login":
      return `Sign in to ${label} to see its plan limits.`;
    case "api-key":
      return "API keys have no plan usage";
    case "keychain-denied":
      return `A ${label} login exists, but macOS Keychain denied access to it — approve the prompt (choose “Always Allow”) to show its limits${retry}`;
    case "keychain-unreadable":
      return `The ${label} Keychain entry could not be parsed.`;
  }
}

/** `Retry-After` as seconds or an HTTP date. */
export function retryAfterSecs(value: string | null, now: number): number | null {
  const text = value?.trim();
  if (!text) return null;
  if (/^\d+$/.test(text)) return Number(text);
  const at = Date.parse(text);
  return Number.isFinite(at) ? Math.max(0, Math.round((at - now) / 1000)) : null;
}

function percent(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : null;
}

/** ISO strings or epoch seconds. */
function resetTime(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value < 10_000_000_000 ? value * 1000 : value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** Codex labels a window by its length: 5 hours, a week, or (free plans) 30 days. */
export function windowLabel(seconds: number): string {
  const day = 86_400;
  if (seconds >= 28 * day) return "Monthly";
  if (seconds >= 5 * day) return "Weekly";
  return "Session";
}

/** Claude's `/api/oauth/usage`: the 5-hour and 7-day buckets, each a 0–100 `utilization`. */
export function claudeUsageWindows(body: unknown): PlanLimitWindow[] | null {
  const windows: PlanLimitWindow[] = [];
  for (const [key, label] of [
    ["five_hour", "Session"],
    ["seven_day", "Weekly"],
  ] as const) {
    const bucket = object(object(body)?.[key]);
    const used = percent(bucket?.utilization);
    if (used !== null) windows.push({ label, usedPercent: used, resetsAt: resetTime(bucket?.resets_at) });
  }
  return windows.length ? windows : null;
}

/** "plus" reads "Plus"; an id such as "self_serve_business" reads "Self serve business". */
export function codexPlanLabel(plan: unknown): string | null {
  const words = typeof plan === "string" ? plan.replaceAll("_", " ").trim().replace(/\s+/g, " ") : "";
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : null;
}

/** Codex's `/wham/usage`: the primary and secondary windows and the live plan. */
export function codexUsageReading(body: unknown): Reading | null {
  const limits = object(object(body)?.rate_limit);
  const windows: PlanLimitWindow[] = [];
  for (const key of ["primary_window", "secondary_window"]) {
    const window = object(limits?.[key]);
    const used = percent(window?.used_percent);
    if (used === null) continue;
    const seconds = typeof window?.limit_window_seconds === "number" ? window.limit_window_seconds : 0;
    windows.push({ label: windowLabel(seconds), usedPercent: used, resetsAt: resetTime(window?.reset_at) });
  }
  return windows.length ? { windows, plan: codexPlanLabel(object(body)?.plan_type) } : null;
}

function fingerprint(read: LoginRead): string {
  const identity = read.login ? read.login.token : `none:${read.problem ?? ""}`;
  return createHash("sha256").update(identity).digest("hex").slice(0, 16);
}

/**
 * Live plan windows for Claude Code and Codex, read the way their own CLIs read them. Results
 * are kept and shown at once (and across launches); a refresh asks again only when the last
 * attempt is 30 seconds old and no backoff holds. Tokens are read in place for each request.
 */
export class PlanLimitsService {
  private readonly now: () => number;
  private entries: Partial<Record<PlanLimitProviderId, Entry>> | null = null;
  /** The login each failure was against, as a short digest. Kept in memory only. */
  private readonly failedLogins = new Map<PlanLimitProviderId, string>();
  private readonly inflight = new Map<PlanLimitProviderId, Promise<void>>();

  constructor(private readonly options: PlanLimitsOptions) {
    this.now = options.now ?? Date.now;
  }

  async limits(request: PlanLimitsRequest = {}): Promise<PlanLimits> {
    const entries = await this.load();
    if (request.refresh) await Promise.all(providers.map((provider) => this.refresh(provider.id)));
    const codexLog = await this.options.codexLogLimits?.().catch(() => null);
    const now = this.now();
    return {
      providers: providers.map(({ id, label }): PlanLimitProvider => {
        const entry = entries[id] ?? emptyEntry();
        const live = entry.usage && entry.fetchedAt !== null ? { ...entry.usage, readAt: entry.fetchedAt } : null;
        const log = id === "codex" ? codexLog : null;
        const shown = live && (!log || live.readAt >= log.readAt) ? live : log;
        return {
          id,
          label,
          plan: shown?.plan ?? live?.plan ?? log?.plan ?? null,
          windows: shown?.windows ?? [],
          source: shown ? (shown === live ? "live" : "log") : null,
          readAt: shown?.readAt ?? null,
          message: planLimitMessage(id, entry, now),
        };
      }),
    };
  }

  private refresh(id: PlanLimitProviderId): Promise<void> {
    const running = this.inflight.get(id);
    if (running) return running;
    const next = this.probe(id).finally(() => this.inflight.delete(id));
    this.inflight.set(id, next);
    return next;
  }

  private async probe(id: PlanLimitProviderId): Promise<void> {
    const entries = await this.load();
    const entry = (entries[id] ??= emptyEntry());
    const now = this.now();
    if (now - entry.checkedAt < MIN_INTERVAL_MS) return;
    const holding = entry.retryAt !== null && now < entry.retryAt;
    if (holding && !aboutLogin(entry.error)) return;

    const read = await (id === "claude-code" ? this.options.readClaudeLogin() : this.options.readCodexLogin()).catch(
      (): LoginRead => ({ login: null, problem: null }),
    );
    const login = fingerprint(read);
    // A rejected login holds its backoff; a different one is asked at once.
    if (holding && this.failedLogins.get(id) === login) return;

    let result: Reading | ProbeError;
    if (!read.login) {
      result =
        read.problem === "keychain-denied" || read.problem === "keychain-unreadable" || read.problem === "api-key"
          ? { kind: read.problem }
          : { kind: "no-login" };
    } else if (id === "claude-code") {
      result = await this.request(CLAUDE_USAGE_URL, read.login.token, {
        "anthropic-beta": "oauth-2025-04-20",
        "Content-Type": "application/json",
      }).then((body) => {
        if ("kind" in body) return body;
        const windows = claudeUsageWindows(body.json);
        return windows ? { windows, plan: read.login!.plan ?? null } : ({ kind: "schema" } as const);
      });
      // The Keychain was denied and the file it fell back to was rejected: the file is stale.
      if ("kind" in result && result.kind === "unauthorized" && read.problem === "keychain-denied") {
        result = { kind: "keychain-denied" };
      }
    } else {
      const headers: Record<string, string> = {};
      if (read.login.accountId) headers["chatgpt-account-id"] = read.login.accountId;
      result = await this.request(CODEX_USAGE_URL, read.login.token, headers).then((body) =>
        "kind" in body ? body : (codexUsageReading(body.json) ?? ({ kind: "schema" } as const)),
      );
    }

    const done = this.now();
    entry.checkedAt = done;
    if ("kind" in result) {
      entry.error = result;
      entry.retryAt = done + backoffMs(result);
      this.failedLogins.set(id, login);
    } else {
      entry.usage = result;
      entry.fetchedAt = done;
      entry.error = null;
      entry.retryAt = null;
      this.failedLogins.delete(id);
    }
    await this.save();
  }

  /** One GET. Only the status class and Retry-After are kept from a failure, never the body. */
  private async request(
    url: string,
    token: string,
    headers: Record<string, string>,
  ): Promise<{ json: unknown } | ProbeError> {
    let response: Awaited<ReturnType<UsageFetch>>;
    try {
      response = await this.options.fetch(url, {
        method: "GET",
        headers: { ...headers, Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(requestTimeoutMs),
        // The token goes to this host only.
        redirect: "error",
      });
    } catch (error) {
      const name = (error as { name?: string } | null)?.name;
      return { kind: "network", timeout: name === "TimeoutError" || name === "AbortError" };
    }
    if (!response.ok) {
      const retryAfter = retryAfterSecs(response.headers.get("retry-after"), this.now());
      if (response.status === 401 || response.status === 403) return { kind: "unauthorized", status: response.status };
      if (response.status === 429) return { kind: "rate-limited", retryAfterSecs: retryAfter };
      return { kind: "http", status: response.status, retryAfterSecs: retryAfter };
    }
    try {
      return { json: await response.json() };
    } catch {
      return { kind: "schema" };
    }
  }

  private async load(): Promise<Partial<Record<PlanLimitProviderId, Entry>>> {
    if (this.entries) return this.entries;
    let entries: Partial<Record<PlanLimitProviderId, Entry>> = {};
    if (this.options.cacheFile) {
      try {
        const saved = JSON.parse(await readFile(this.options.cacheFile, "utf8")) as {
          version?: number;
          entries?: Partial<Record<PlanLimitProviderId, Entry>>;
        };
        if (saved.version === cacheVersion && saved.entries) entries = saved.entries;
      } catch {
        // Nothing saved yet.
      }
    }
    this.entries ??= entries;
    return this.entries;
  }

  private async save(): Promise<void> {
    const file = this.options.cacheFile;
    if (!file || !this.entries) return;
    try {
      await mkdir(dirname(file), { recursive: true });
      const temporary = `${file}.tmp`;
      await writeFile(temporary, JSON.stringify({ version: cacheVersion, entries: this.entries }));
      await rename(temporary, file);
    } catch {
      // A reading that cannot be saved is still shown; the next launch asks again.
    }
  }
}

function emptyEntry(): Entry {
  return { usage: null, fetchedAt: null, error: null, checkedAt: 0, retryAt: null };
}
