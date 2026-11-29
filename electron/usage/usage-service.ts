import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type {
  UsageOverview,
  UsageOverviewRequest,
  UsageScope,
  UsageSessionsPage,
  UsageSessionsRequest,
  UsageSourceId,
  UsageSourceStatus,
} from "../../src/types/usage";
import { usageOverview, usageSessionsPage, usageWindow } from "./aggregate";
import { CLAUDE_LINE_MARKERS, readClaudeLine } from "./claude-log";
import { CODEX_LINE_MARKERS, initialCodexState, readCodexLine, type CodexLogState } from "./codex-log";
import { readJsonlFrom } from "./jsonl-reader";
import { UsagePricing } from "./pricing";
import { SOURCE_LABELS, totalTokens, type UsageRecord } from "./records";
import {
  emptyRoderAnalyticsCache,
  refreshRoderAnalytics,
  roderAnalyticsRecords,
  type EngineRequest,
  type RoderAnalyticsCache,
} from "./roder-analytics";

/** The longest period (90 days), the equally long period before it, and a day of slack. */
export const USAGE_RETENTION_DAYS = 181;
const dayMs = 24 * 60 * 60 * 1000;
/** Requests within this time reuse the last scan; the refresh button scans again. */
const scanTtlMs = 60_000;
const cacheVersion = 1;
const scanConcurrency = 4;

type LogSourceId = Exclude<UsageSourceId, "roder">;

export type UsageLogSource = { id: LogSourceId; roots: string[] };

export type UsageServiceOptions = {
  /** Where parsed usage is kept (inside the app's own profile). Logs are never written. */
  cacheDir: string;
  logSources: UsageLogSource[];
  /** Calls the Roder engine. Without it, Roder's own usage is not reported. */
  engineRequest?: EngineRequest;
  /** The folders (and worktrees) of a workspace, for the "Current" project filter. */
  resolveProjectPaths?: (workspaceId: string) => Promise<string[]>;
  pricing?: UsagePricing;
  now?: () => number;
};

/** What is known about one log file. Saved per file, so a refresh rewrites only what changed. */
type LogFile = {
  sourceId: LogSourceId;
  path: string;
  size: number;
  mtimeMs: number;
  /** Bytes already read. A grown file is read from here. */
  offset: number;
  codex: CodexLogState | null;
  records: UsageRecord[];
  skipped: number;
};

type SavedLogFile = Omit<LogFile, "records"> & {
  version: number;
  strings: string[];
  /** id, time, model, session, project, input, output, cache read, cache write, reasoning, logged cost. */
  records: (number | null)[][];
};

type Scan = { at: number; records: UsageRecord[]; sources: UsageSourceStatus[] };

function saved(file: LogFile): SavedLogFile {
  const strings: string[] = [];
  const indexes = new Map<string, number>();
  const intern = (value: string | null): number | null => {
    if (value === null) return null;
    let index = indexes.get(value);
    if (index === undefined) {
      index = strings.push(value) - 1;
      indexes.set(value, index);
    }
    return index;
  };
  return {
    ...file,
    version: cacheVersion,
    strings,
    records: file.records.map((record) => [
      record.id,
      record.at,
      intern(record.model),
      intern(record.sessionId),
      intern(record.projectPath),
      record.inputTokens,
      record.outputTokens,
      record.cacheReadTokens,
      record.cacheWriteTokens,
      record.reasoningTokens,
      record.loggedCostUsd,
    ]),
  };
}

function restored(value: SavedLogFile): LogFile | null {
  if (value?.version !== cacheVersion || !Array.isArray(value.records) || !Array.isArray(value.strings)) return null;
  const string = (index: number | null) => (index === null ? null : (value.strings[index] ?? null));
  return {
    sourceId: value.sourceId,
    path: value.path,
    size: value.size,
    mtimeMs: value.mtimeMs,
    offset: value.offset,
    codex: value.codex,
    skipped: value.skipped,
    records: value.records.map((row) => ({
      id: row[0]!,
      sourceId: value.sourceId,
      at: row[1]!,
      model: string(row[2]!) ?? "unknown",
      sessionId: string(row[3]!),
      projectPath: string(row[4]!),
      inputTokens: row[5]!,
      outputTokens: row[6]!,
      cacheReadTokens: row[7]!,
      cacheWriteTokens: row[8]!,
      reasoningTokens: row[9]!,
      loggedCostUsd: row[10]!,
    })),
  };
}

async function collectLogs(dir: string, found: { path: string; size: number; mtimeMs: number }[]): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  await Promise.all(
    entries.map(async (entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return collectLogs(path, found);
      if (!entry.isFile() || !entry.name.endsWith(".jsonl")) return;
      const info = await stat(path).catch(() => null);
      if (info) found.push({ path, size: info.size, mtimeMs: info.mtimeMs });
    }),
  );
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

/**
 * Local usage across the agent backends the app runs: Roder's engine analytics, and the session
 * logs Claude Code and Codex write themselves. Logs are read, never written, and nothing here
 * uses the network. Parsed usage is kept in the app's profile, so a refresh reads only the
 * bytes appended since the last one, and usage survives after a CLI prunes its own logs.
 */
export class UsageService {
  private readonly pricing: UsagePricing;
  private readonly now: () => number;
  private files: Map<string, LogFile> | null = null;
  private roder: RoderAnalyticsCache | null = null;
  private lastScan: Scan | null = null;
  private scanning: Promise<Scan> | null = null;

  constructor(private readonly options: UsageServiceOptions) {
    this.pricing = options.pricing ?? new UsagePricing();
    this.now = options.now ?? Date.now;
  }

  async overview(request: UsageOverviewRequest): Promise<UsageOverview> {
    const [scan, projectPaths] = await Promise.all([this.scan(request.refresh === true), this.projectPaths(request)]);
    const now = this.now();
    return usageOverview(scan.records, scan.sources, this.pricing, usageWindow(request, now, projectPaths), now);
  }

  async sessions(request: UsageSessionsRequest): Promise<UsageSessionsPage> {
    const [scan, projectPaths] = await Promise.all([this.scan(false), this.projectPaths(request)]);
    const window = usageWindow(request, this.now(), projectPaths);
    return usageSessionsPage(scan.records, this.pricing, window.current, request);
  }

  private async projectPaths(scope: UsageScope): Promise<string[] | null> {
    if (!scope.workspaceId) return null;
    return (await this.options.resolveProjectPaths?.(scope.workspaceId)) ?? [];
  }

  private scan(force: boolean): Promise<Scan> {
    if (this.scanning) return this.scanning;
    if (!force && this.lastScan && this.now() - this.lastScan.at < scanTtlMs) return Promise.resolve(this.lastScan);
    this.scanning = this.runScan().finally(() => {
      this.scanning = null;
    });
    return this.scanning;
  }

  private cachePath(name: string): string {
    return join(this.options.cacheDir, name);
  }

  private fileCachePath(path: string): string {
    return this.cachePath(join("files", `${createHash("sha256").update(path).digest("hex").slice(0, 32)}.json`));
  }

  private async write(path: string, value: unknown): Promise<void> {
    const temporary = `${path}.tmp`;
    await writeFile(temporary, JSON.stringify(value));
    await rename(temporary, path);
  }

  private async load(): Promise<Map<string, LogFile>> {
    if (this.files) return this.files;
    const files = new Map<string, LogFile>();
    const dir = this.cachePath("files");
    await mkdir(dir, { recursive: true });
    const names = (await readdir(dir).catch(() => [])).filter((name) => name.endsWith(".json"));
    await Promise.all(
      names.map(async (name) => {
        try {
          const file = restored(JSON.parse(await readFile(join(dir, name), "utf8")) as SavedLogFile);
          if (file) files.set(file.path, file);
          else await rm(join(dir, name), { force: true });
        } catch {
          // An unreadable cache entry is rebuilt from its log.
        }
      }),
    );
    try {
      const roder = JSON.parse(await readFile(this.cachePath("roder.json"), "utf8")) as RoderAnalyticsCache & {
        version?: number;
      };
      if (roder.version === cacheVersion && roder.days && roder.workspaces) this.roder = roder;
    } catch {
      // No saved Roder days yet.
    }
    this.roder ??= emptyRoderAnalyticsCache();
    this.files = files;
    return files;
  }

  /** Reads what was appended to one log since its last scan, or all of it when it shrank. */
  private async readLog(
    sourceId: LogSourceId,
    path: string,
    size: number,
    mtimeMs: number,
    known: LogFile | undefined,
  ) {
    const resume = known !== undefined && known.sourceId === sourceId && size >= known.offset;
    const file: LogFile = {
      sourceId,
      path,
      size,
      mtimeMs,
      offset: resume ? known.offset : 0,
      codex:
        sourceId === "codex"
          ? resume && known.codex
            ? known.codex
            : initialCodexState(basename(path, ".jsonl"))
          : null,
      records: [],
      skipped: resume ? known.skipped : 0,
    };
    // One response is logged several times with a growing count; the largest wins.
    const byId = new Map<number, UsageRecord>();
    for (const record of resume ? known.records : []) byId.set(record.id, record);
    const keep = (result: { record: UsageRecord } | { skipped: true } | null) => {
      if (!result) return;
      if ("skipped" in result) {
        file.skipped += 1;
        return;
      }
      const previous = byId.get(result.record.id);
      if (!previous || totalTokens(result.record) > totalTokens(previous)) byId.set(result.record.id, result.record);
    };
    file.offset = await readJsonlFrom(
      path,
      file.offset,
      sourceId === "codex" ? CODEX_LINE_MARKERS : CLAUDE_LINE_MARKERS,
      sourceId === "codex"
        ? (line) => keep(readCodexLine(line, file.codex!))
        : (line) => keep(readClaudeLine(line, path)),
    );
    file.records = [...byId.values()];
    return file;
  }

  private async runScan(): Promise<Scan> {
    const files = await this.load();
    const now = this.now();
    const oldest = now - USAGE_RETENTION_DAYS * dayMs;
    const sources: UsageSourceStatus[] = [];
    const visited = new Set<string>();

    for (const source of this.options.logSources) {
      const found: { path: string; size: number; mtimeMs: number }[] = [];
      await Promise.all(source.roots.map((root) => collectLogs(root, found)));
      // A log last written before the oldest reportable day has nothing to add.
      const recent = found.filter((file) => file.mtimeMs >= oldest).sort((a, b) => a.path.localeCompare(b.path));
      let failures = 0;
      let next = 0;
      const worker = async () => {
        for (;;) {
          const candidate = recent[next++];
          if (!candidate) return;
          visited.add(candidate.path);
          const known = files.get(candidate.path);
          if (known?.sourceId === source.id && known.size === candidate.size && known.mtimeMs === candidate.mtimeMs) {
            continue;
          }
          try {
            const file = await this.readLog(source.id, candidate.path, candidate.size, candidate.mtimeMs, known);
            files.set(file.path, file);
            await this.write(this.fileCachePath(file.path), saved(file));
          } catch {
            failures += 1;
          }
        }
      };
      await Promise.all(Array.from({ length: scanConcurrency }, worker));

      const detected = (await Promise.all(source.roots.map(exists))).some(Boolean);
      let skipped = 0;
      for (const file of files.values()) if (file.sourceId === source.id) skipped += file.skipped;
      sources.push({
        id: source.id,
        label: SOURCE_LABELS[source.id],
        detected,
        recordCount: 0,
        paths: source.roots,
        warning:
          failures > 0 || skipped > 0
            ? `${failures} usage files could not be read; ${skipped} usage rows had no valid timestamp.`
            : detected
              ? null
              : "No local usage logs were found.",
      });
    }

    // Usage from a log that was pruned stays reportable until it is older than any period.
    for (const [path, file] of files) {
      file.records = file.records.filter((record) => record.at >= oldest);
      if (!visited.has(path) && file.records.length === 0) {
        files.delete(path);
        await rm(this.fileCachePath(path), { force: true });
      }
    }

    const roder = await this.scanRoder(now);
    const records = this.merge([...files.values()], roder.records);
    const statuses = [roder.status, ...sources].map((status) => {
      const recordCount = records.reduce((total, record) => total + (record.sourceId === status.id ? 1 : 0), 0);
      const quiet = status.detected && !status.warning && recordCount === 0;
      return { ...status, recordCount, warning: quiet ? "Found, but it has no recent usage." : status.warning };
    });
    this.lastScan = { at: this.now(), records, sources: statuses };
    return this.lastScan;
  }

  private async scanRoder(now: number): Promise<{ records: UsageRecord[]; status: UsageSourceStatus }> {
    const cache = this.roder ?? emptyRoderAnalyticsCache();
    let warning: string | null = null;
    const request = this.options.engineRequest;
    if (request) {
      try {
        await refreshRoderAnalytics(request, cache, now, USAGE_RETENTION_DAYS);
        await this.write(this.cachePath("roder.json"), { version: cacheVersion, ...cache });
      } catch (error) {
        warning = `Roder's analytics could not be read, so saved days are shown: ${(error as Error).message}`;
      }
    }
    return {
      records: roderAnalyticsRecords(cache, now, USAGE_RETENTION_DAYS),
      status: {
        id: "roder",
        label: SOURCE_LABELS.roder,
        detected: request !== undefined,
        recordCount: 0,
        paths: [],
        warning,
      },
    };
  }

  /** One list in time order, with a response that two logs both hold counted once. */
  private merge(files: LogFile[], roder: UsageRecord[]): UsageRecord[] {
    const byId = new Map<number, UsageRecord>();
    for (const file of files.sort((a, b) => a.path.localeCompare(b.path))) {
      for (const record of file.records) {
        const previous = byId.get(record.id);
        if (!previous || (file.sourceId === "claude-code" && totalTokens(record) > totalTokens(previous))) {
          byId.set(record.id, record);
        }
      }
    }
    for (const record of roder) byId.set(record.id, record);
    return [...byId.values()].sort((a, b) => a.at - b.at || a.id - b.id);
  }
}

/** Where the CLIs keep their session logs. Each honours the CLI's own override variable. */
export function defaultUsageLogSources(env: NodeJS.ProcessEnv, home: string): UsageLogSource[] {
  const roots = (name: string, fallback: string[]): string[] => {
    const value = env[name]?.trim();
    return value ? value.split(process.platform === "win32" ? ";" : ":").filter(Boolean) : fallback;
  };
  const config = env.XDG_CONFIG_HOME?.trim() || join(home, ".config");
  return [
    {
      id: "claude-code",
      roots: roots("CLAUDE_CONFIG_DIR", [join(config, "claude"), join(home, ".claude")]).map((root) =>
        join(root, "projects"),
      ),
    },
    { id: "codex", roots: roots("CODEX_HOME", [join(home, ".codex")]).map((root) => join(root, "sessions")) },
  ];
}
