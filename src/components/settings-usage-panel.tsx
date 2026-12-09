import { ArrowDown, ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, RefreshCcw, Search } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { UsageChart, type UsageMeasure } from "@/components/usage/usage-chart";
import {
  formatUsageCost,
  formatUsageDelta,
  formatUsageShare,
  formatUsageTokens,
  usageTotalTokens,
} from "@/lib/usage-format";
import { cn } from "@/lib/utils";
import { useRoderStore } from "@/stores/roder-store";
import type {
  PlanLimitProvider,
  PlanLimits as PlanLimitsSnapshot,
  UsageGroup,
  UsageOverview,
  UsageScope,
  UsageSessionSort,
  UsageSessionsPage,
  UsageSourceId,
} from "@/types/usage";

const periods = [7, 30, 90] as const;
const sessionPageSize = 10;
const updatedTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const lastActiveDate = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "numeric", day: "numeric" });
const dayTitle = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
const snapshotDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
const resetDate = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** Settings > Usage: local token usage and estimated API cost across projects and agent backends. */
export function SettingsUsagePanel(): React.JSX.Element {
  const workspaceId = useRoderStore((state) => state.selectedWorkspaceId);
  const workspaceName = useRoderStore(
    (state) => state.workspaces.find((workspace) => workspace.id === state.selectedWorkspaceId)?.name ?? null,
  );
  const [currentProject, setCurrentProject] = useState(false);
  const [periodDays, setPeriodDays] = useState<number>(7);
  const [day, setDay] = useState<string | null>(null);
  const [measure, setMeasure] = useState<UsageMeasure>("cost");
  const [overview, setOverview] = useState<UsageOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [settledRequest, setSettledRequest] = useState<string | null>(null);
  const [refreshCount, setRefreshCount] = useState(0);
  const lastRefresh = useRef(0);

  const projectScope = currentProject && Boolean(workspaceId);
  const scopeWorkspaceId = projectScope ? workspaceId : null;
  const request = `${periodDays}:${day ?? ""}:${scopeWorkspaceId ?? ""}:${refreshCount}`;
  const loading = settledRequest !== request;

  useEffect(() => {
    let cancelled = false;
    // Only the refresh button asks for a new scan; changing a filter reuses the last one.
    const refresh = refreshCount !== lastRefresh.current;
    lastRefresh.current = refreshCount;
    void (async () => {
      try {
        const next = await window.roderDesktop.usageOverview({
          periodDays,
          day,
          workspaceId: scopeWorkspaceId,
          refresh,
        });
        if (cancelled) return;
        setOverview(next);
        setError(null);
      } catch (reason) {
        if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason));
      }
      if (!cancelled) setSettledRequest(request);
    })();
    return () => {
      cancelled = true;
    };
  }, [periodDays, day, scopeWorkspaceId, refreshCount, request]);

  const scope: UsageScope = { periodDays, day, workspaceId: scopeWorkspaceId };

  return (
    <div className="flex flex-col gap-4" data-usage-page="">
      <header className="border-b border-border pb-4">
        <h1 className="text-lg font-semibold">Usage</h1>
        <p className="mt-1 text-base font-normal text-muted-foreground">
          Model tokens, estimated costs, and provider plan limits.
        </p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="min-w-0 truncate text-sm text-muted-foreground" data-usage-scope-label="">
          {projectScope ? (workspaceName ?? "This project") : "All projects"}
        </span>
        <div className="flex flex-none items-center gap-2">
          <Segmented
            label="Usage scope"
            value={projectScope ? "current" : "all"}
            options={[
              { value: "all", label: "All projects" },
              { value: "current", label: "Current", disabled: !workspaceId },
            ]}
            onChange={(value) => setCurrentProject(value === "current")}
          />
          <Segmented
            label="Usage period"
            value={day ? "" : String(periodDays)}
            options={periods.map((value) => ({ value: String(value), label: `${value}D` }))}
            onChange={(value) => {
              setDay(null);
              setPeriodDays(Number(value));
            }}
          />
          <Button
            variant="ghost"
            size="icon"
            aria-label="Refresh usage"
            disabled={loading}
            onClick={() => setRefreshCount((count) => count + 1)}
          >
            <RefreshCcw className={cn("size-3.5", loading && "animate-spin")} />
          </Button>
        </div>
      </div>

      {error && overview ? (
        <p className="rounded-lg bg-amber-100/60 px-3 py-2 text-sm text-amber-700 dark:bg-amber-400/10 dark:text-amber-300">
          Showing saved usage. Refresh failed: {error}
        </p>
      ) : null}

      {overview ? (
        <>
          <DailyUsage
            overview={overview}
            measure={measure}
            day={day}
            onMeasure={setMeasure}
            onSelectDay={setDay}
            onClearDay={() => setDay(null)}
          />
          <Metrics overview={overview} />
          <PlanLimits refreshCount={refreshCount} />
          <Breakdown overview={overview} />
          <Sessions
            key={`${periodDays}:${day ?? ""}:${scopeWorkspaceId ?? ""}`}
            scope={scope}
            sessionCount={overview.sessionCount}
            generatedAt={overview.generatedAt}
          />
          <Sources overview={overview} loading={loading} />
        </>
      ) : loading ? (
        <div className="flex flex-col gap-4" aria-busy="true">
          <span className="sr-only">Loading usage…</span>
          <Skeleton className="h-72 rounded-xl bg-muted/40" />
          <div className="grid grid-cols-2 gap-1 @2xl:grid-cols-4">
            {[0, 1, 2, 3].map((index) => (
              <Skeleton key={index} className="h-24 rounded-lg bg-muted/40" />
            ))}
          </div>
          <Skeleton className="h-52 rounded-xl bg-muted/30" />
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3 py-16">
          <p className="text-base text-muted-foreground">{error ?? "No usage has been recorded yet."}</p>
          <Button variant="outline" size="sm" onClick={() => setRefreshCount((count) => count + 1)}>
            Refresh usage
          </Button>
        </div>
      )}
    </div>
  );
}

type SegmentedOption = { value: string; label: string; disabled?: boolean };

function Segmented({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: SegmentedOption[];
  onChange: (value: string) => void;
}): React.JSX.Element {
  return (
    <div role="group" aria-label={label} className="flex rounded-lg bg-muted/50 p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          disabled={option.disabled}
          className={cn(
            "h-6 rounded-md px-2 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-45",
            option.value === value
              ? "bg-background text-foreground shadow-sm ring-1 ring-border/60"
              : "text-muted-foreground hover:text-foreground",
          )}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** A grey frame holding white cards, as the page's sections are grouped. */
function Frame({ children, className, ...props }: React.ComponentProps<"section">): React.JSX.Element {
  return (
    <section className={cn("rounded-xl bg-muted/40 p-1", className)} {...props}>
      {children}
    </section>
  );
}

function Card({ children, className, ...props }: React.ComponentProps<"div">): React.JSX.Element {
  return (
    <div className={cn("min-w-0 rounded-lg bg-card ring-1 ring-border/70", className)} {...props}>
      {children}
    </div>
  );
}

function Caption({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <span className="text-xs tracking-wide text-muted-foreground uppercase">{children}</span>;
}

function measured(group: UsageGroup, measure: UsageMeasure): number {
  return measure === "cost" ? (group.costUsd ?? 0) : usageTotalTokens(group);
}

function DailyUsage({
  overview,
  measure,
  day,
  onMeasure,
  onSelectDay,
  onClearDay,
}: {
  overview: UsageOverview;
  measure: UsageMeasure;
  day: string | null;
  onMeasure: (measure: UsageMeasure) => void;
  onSelectDay: (day: string) => void;
  onClearDay: () => void;
}): React.JSX.Element {
  const cost = measure === "cost";
  const { summary } = overview;
  const sources = overview.bySource.toSorted((a, b) => measured(b, measure) - measured(a, measure)).slice(0, 5);
  const sourceTotal = Math.max(
    sources.reduce((total, source) => total + measured(source, measure), 0),
    Number.MIN_VALUE,
  );

  return (
    <Frame aria-label="Daily usage" data-usage-section="daily">
      <div className="flex h-10 items-center gap-3 px-3">
        <h2 className="text-base font-medium">Daily usage</h2>
        {day ? (
          <button
            type="button"
            className="rounded-md px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            onClick={onClearDay}
          >
            {dayTitle.format(new Date(overview.since))} · Clear
          </button>
        ) : null}
        <div className="ml-auto">
          <Segmented
            label="Chart measure"
            value={measure}
            options={[
              { value: "tokens", label: "Tokens" },
              { value: "cost", label: "Cost" },
            ]}
            onChange={(value) => onMeasure(value as UsageMeasure)}
          />
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <Card className="flex flex-col gap-6 p-5 @2xl:flex-row @2xl:items-end">
          <div className="min-w-0 @2xl:w-80 @2xl:flex-none">
            <div className="flex items-center gap-2">
              <span className="size-1.5 rounded-sm bg-emerald-500" />
              <Caption>{cost ? "Estimated API cost" : "Processed tokens"}</Caption>
            </div>
            <p className="mt-1 text-4xl leading-tight font-semibold tabular-nums" data-usage-total="">
              {cost ? formatUsageCost(summary.costUsd) : formatUsageTokens(usageTotalTokens(summary))}
            </p>
            <p className="mt-1 max-w-80 text-xs leading-relaxed font-normal text-muted-foreground">
              {cost
                ? "Estimated from local usage at published provider rates. Actual billing may vary."
                : `${summary.recordCount.toLocaleString()} locally observed usage records in this period.`}
            </p>
          </div>
          <div className="min-w-0 flex-1">
            <div className="mb-3 flex justify-between gap-3">
              <Caption>{cost ? "Cost by source" : "Tokens by source"}</Caption>
              <span className="text-xs text-muted-foreground">
                {sources.length} active {sources.length === 1 ? "source" : "sources"}
              </span>
            </div>
            <div className="grid gap-x-6 gap-y-4 @md:grid-cols-2">
              {sources.map((source) => (
                <div key={source.key} className="flex min-w-0 flex-col gap-1.5" data-usage-source={source.key}>
                  <div className="flex justify-between gap-3 text-sm">
                    <span className="truncate text-muted-foreground">{source.label}</span>
                    <span className="flex-none tabular-nums">
                      {cost ? formatUsageCost(source.costUsd) : formatUsageTokens(usageTotalTokens(source))}
                    </span>
                  </div>
                  <div className="h-1 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-foreground/70"
                      style={{ width: `${Math.min(1, measured(source, measure) / sourceTotal) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Card>

        <Card className="p-4">
          {summary.recordCount === 0 ? (
            <p className="flex h-56 items-center justify-center text-base text-muted-foreground">
              No usage in this period.
            </p>
          ) : (
            <UsageChart days={overview.days} measure={measure} onSelectDay={day ? undefined : onSelectDay} />
          )}
        </Card>
      </div>
    </Frame>
  );
}

function Metrics({ overview }: { overview: UsageOverview }): React.JSX.Element {
  const { summary, previousSummary } = overview;
  const observedInput = Math.max(1, summary.inputTokens + summary.cacheReadTokens);
  const metrics = [
    {
      id: "cost",
      name: "Cost",
      value: formatUsageCost(summary.costUsd),
      hint:
        summary.costStatus === "partial"
          ? "Some models are unpriced"
          : summary.costStatus === "unknown"
            ? "Pricing unavailable"
            : "Estimated from local usage",
      change: formatUsageDelta(summary.costUsd, previousSummary.costUsd),
    },
    {
      id: "tokens",
      name: "Tokens",
      value: formatUsageTokens(usageTotalTokens(summary)),
      // Reasoning is output the model produced.
      hint: `${formatUsageTokens(summary.inputTokens)} in · ${formatUsageTokens(summary.outputTokens + summary.reasoningTokens)} out`,
      change: formatUsageDelta(usageTotalTokens(summary), usageTotalTokens(previousSummary)),
    },
    {
      id: "cache-reads",
      name: "Cache reads",
      value: formatUsageTokens(summary.cacheReadTokens),
      hint: `${Math.round((summary.cacheReadTokens / observedInput) * 100)}% of observed input`,
      change: formatUsageDelta(summary.cacheReadTokens, previousSummary.cacheReadTokens),
    },
    {
      id: "sessions",
      name: "Active sessions",
      value: overview.sessionCount.toLocaleString(),
      hint: `${summary.recordCount.toLocaleString()} usage records`,
      change: formatUsageDelta(overview.sessionCount, overview.previousSessionCount),
    },
  ];
  return (
    <Frame aria-label="Usage totals" className="grid grid-cols-2 gap-1 @2xl:grid-cols-4" data-usage-section="metrics">
      {metrics.map((metric) => (
        <Card key={metric.id} className="flex min-h-24 flex-col p-4" data-usage-metric={metric.id}>
          <div className="flex justify-between gap-2 text-xs text-muted-foreground">
            <span className="font-medium">{metric.name}</span>
            {metric.change ? <span className="flex-none">{metric.change}</span> : null}
          </div>
          <p className="mt-2 truncate text-xl font-medium tabular-nums">{metric.value}</p>
          <p className="mt-2 truncate text-xs font-normal text-muted-foreground">{metric.hint}</p>
        </Card>
      ))}
    </Frame>
  );
}

function PlanLimits({ refreshCount }: { refreshCount: number }): React.JSX.Element {
  // `at` is when the reading arrived: reset countdowns are worked out from it, not during render.
  const [limits, setLimits] = useState<{ snapshot: PlanLimitsSnapshot; at: number } | null>(null);
  const [checking, setChecking] = useState(true);
  const painted = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setChecking(true);
      // Paint what was last read at once, then ask the providers. The main process skips a
      // provider it asked in the last 30 seconds or that is backing off.
      if (!painted.current) {
        painted.current = true;
        const saved = await window.roderDesktop.usagePlanLimits({ refresh: false }).catch(() => null);
        if (cancelled) return;
        if (saved) setLimits({ snapshot: saved, at: Date.now() });
      }
      const fresh = await window.roderDesktop.usagePlanLimits({ refresh: true }).catch(() => null);
      if (cancelled) return;
      if (fresh) setLimits({ snapshot: fresh, at: Date.now() });
      setChecking(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshCount]);

  return (
    <Frame aria-label="Plan limits" data-usage-section="limits">
      <div className="flex items-center justify-between gap-3 px-3 py-2">
        <h2 className="text-base font-medium">Plan limits</h2>
        <span className="text-xs text-muted-foreground">{checking ? "Checking…" : "From your CLI logins"}</span>
      </div>
      <div className="grid gap-1 @2xl:grid-cols-2">
        {limits
          ? limits.snapshot.providers.map((provider) => (
              <PlanLimitCard key={provider.id} provider={provider} now={limits.at} />
            ))
          : [0, 1].map((index) => <Skeleton key={index} className="h-28 rounded-lg bg-card" />)}
      </div>
    </Frame>
  );
}

export function isProviderSignInMessage(message: string | null | undefined): boolean {
  if (!message) {
    return false;
  }
  return /\bsign in\b|\bsession expired\b/iu.test(message);
}

export function PlanLimitCard({ provider, now }: { provider: PlanLimitProvider; now: number }): React.JSX.Element {
  const isActionableAuthMessage = !provider.windows.length && isProviderSignInMessage(provider.message);

  return (
    <Card className="flex min-h-20 flex-col gap-3 p-3" data-plan-limits={provider.id}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium">{provider.label}</span>
        <span className="truncate text-xs text-muted-foreground">
          {provider.plan ? `${provider.plan} plan` : "Usage limits"}
        </span>
      </div>
      {provider.windows.map((window) => (
        <div key={window.label} className="flex flex-col gap-1.5" data-plan-limit-window={window.label}>
          <div className="flex justify-between gap-3 text-xs">
            <span className="text-muted-foreground">{window.label}</span>
            <span className="tabular-nums">
              {Math.round(window.usedPercent)}% used
              {window.resetsAt ? (
                <span className="text-muted-foreground"> · {resetLabel(window.resetsAt, now)}</span>
              ) : null}
            </span>
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-muted">
            <div
              className={cn("h-full rounded-full", window.usedPercent >= 80 ? "bg-amber-400" : "bg-emerald-500")}
              style={{ width: `${Math.min(100, Math.max(0, window.usedPercent))}%` }}
            />
          </div>
        </div>
      ))}
      {provider.message ? (
        isActionableAuthMessage ? (
          <Link
            to="/settings/$section"
            params={{ section: "providers" }}
            search={true}
            className="inline-flex items-center gap-1 self-start rounded-md text-xs font-medium text-amber-700 underline decoration-amber-700/40 underline-offset-2 transition-colors hover:text-amber-800 hover:decoration-amber-800 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:text-amber-300 dark:decoration-amber-300/40 dark:hover:text-amber-200"
            data-plan-limits-message=""
          >
            <span>{provider.message}</span>
            <ArrowUpRight className="size-3 shrink-0" aria-hidden="true" />
          </Link>
        ) : (
          <p
            className={cn(
              "text-xs font-normal",
              provider.windows.length ? "text-muted-foreground" : "text-amber-700 dark:text-amber-300",
            )}
            data-plan-limits-message=""
          >
            {provider.message}
          </p>
        )
      ) : null}
      {provider.readAt ? (
        <p className="mt-auto text-xs font-normal text-muted-foreground" data-plan-limits-source="">
          {provider.source === "log" ? "From the newest session log" : "Live"} · {readTime(provider.readAt, now)}
        </p>
      ) : provider.message ? null : (
        <p className="text-xs font-normal text-muted-foreground">Not checked yet.</p>
      )}
    </Card>
  );
}

function resetLabel(resetsAt: number, now: number): string {
  const left = resetsAt - now;
  if (left <= 0) return "reset due";
  if (left < 24 * 60 * 60_000) {
    const minutes = Math.ceil(left / 60_000);
    const hours = Math.floor(minutes / 60);
    return `resets in ${hours ? `${hours}h ` : ""}${minutes % 60}m`;
  }
  return `resets ${resetDate.format(new Date(resetsAt))}`;
}

function readTime(at: number, now: number): string {
  const date = new Date(at);
  return new Date(now).toDateString() === date.toDateString()
    ? `updated ${updatedTime.format(date)}`
    : `updated ${resetDate.format(date)}`;
}

const breakdowns = [
  { id: "source", tab: "Providers", column: "Provider" },
  { id: "model", tab: "Models", column: "Model" },
  { id: "project", tab: "Projects", column: "Project" },
] as const;

function Breakdown({ overview }: { overview: UsageOverview }): React.JSX.Element {
  const [kind, setKind] = useState<(typeof breakdowns)[number]["id"]>("source");
  const [expanded, setExpanded] = useState(false);
  const [groups, previous] =
    kind === "model"
      ? [overview.byModel, overview.previousByModel]
      : kind === "project"
        ? [overview.byProject, overview.previousByProject]
        : [overview.bySource, overview.previousBySource];
  const rows = groups.toSorted((a, b) => usageTotalTokens(b) - usageTotalTokens(a));
  const total = Math.max(
    1,
    rows.reduce((sum, row) => sum + usageTotalTokens(row), 0),
  );
  const visible = expanded ? rows : rows.slice(0, 5);

  return (
    <Frame aria-label="Breakdown" data-usage-section="breakdown">
      <div className="flex h-10 items-center justify-between gap-3 px-3">
        <h2 className="text-base font-medium">Breakdown</h2>
        <Segmented
          label="Breakdown by"
          value={kind}
          options={breakdowns.map((entry) => ({ value: entry.id, label: entry.tab }))}
          onChange={(value) => {
            setKind(value as typeof kind);
            setExpanded(false);
          }}
        />
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-muted-foreground">
              <th className="px-3 py-2 font-medium">{breakdowns.find((entry) => entry.id === kind)!.column}</th>
              <th className="px-3 py-2 font-medium">Share</th>
              <th className="px-3 py-2 text-right font-medium">Tokens</th>
              <th className="px-3 py-2 text-right font-medium">Cost</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => {
              const before = previous.find((entry) => entry.key === row.key);
              const change = formatUsageDelta(usageTotalTokens(row), before ? usageTotalTokens(before) : null);
              return (
                <tr key={row.key} className="border-b border-border/60 last:border-0" data-usage-row={row.key}>
                  <td className="max-w-64 truncate px-3 py-2" title={kind === "project" ? row.key : undefined}>
                    {row.label}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums text-muted-foreground">
                    {formatUsageShare((usageTotalTokens(row) / total) * 100)}
                    {change ? ` · ${change}` : ""}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatUsageTokens(usageTotalTokens(row))}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatUsageCost(row.costUsd)}
                    {row.costStatus === "partial" ? "+" : ""}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 ? (
          <p className="flex h-16 items-center justify-center text-sm text-muted-foreground">No contributors found.</p>
        ) : null}
      </Card>
      {rows.length > 5 ? (
        <div className="flex justify-center p-2">
          <Button variant="ghost" size="sm" onClick={() => setExpanded((value) => !value)}>
            {expanded ? "Show less" : `View all ${rows.length}`}
          </Button>
        </div>
      ) : null}
    </Frame>
  );
}

const sourceFilters: Record<string, string> = {
  all: "All providers",
  roder: "Roder",
  "claude-code": "Claude Code",
  codex: "Codex",
};
const sessionSorts: { id: UsageSessionSort; label: string }[] = [
  { id: "last-active", label: "Last active" },
  { id: "tokens", label: "Tokens" },
  { id: "cost", label: "Cost" },
];

function Sessions({
  scope,
  sessionCount,
  generatedAt,
}: {
  scope: UsageScope;
  sessionCount: number;
  generatedAt: number;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [sourceId, setSourceId] = useState<UsageSourceId | null>(null);
  const [sort, setSort] = useState<UsageSessionSort>("tokens");
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<UsageSessionsPage | null>(null);
  const [failed, setFailed] = useState(false);
  const [settledRequest, setSettledRequest] = useState<string | null>(null);
  const { periodDays, day, workspaceId } = scope;
  // `generatedAt` changes when the report is refreshed, so an open page follows it.
  const request = JSON.stringify([periodDays, day, workspaceId, query, sourceId, sort, offset, generatedAt]);
  const loading = open && settledRequest !== request;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    // Typing waits a moment before it asks for a new page.
    const timer = setTimeout(
      async () => {
        try {
          const next = await window.roderDesktop.usageSessions({
            periodDays,
            day,
            workspaceId,
            query,
            sourceId,
            sort,
            offset,
            limit: sessionPageSize,
          });
          if (cancelled) return;
          setPage(next);
          setFailed(false);
        } catch {
          if (!cancelled) setFailed(true);
        }
        if (!cancelled) setSettledRequest(request);
      },
      query ? 200 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, periodDays, day, workspaceId, query, sourceId, sort, offset, request]);

  const total = page?.total ?? sessionCount;

  return (
    <Frame aria-label="Sessions" data-usage-section="sessions">
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="flex flex-col">
          <span className="text-base font-medium">Sessions</span>
          <span className="text-xs text-muted-foreground">{sessionCount.toLocaleString()} in this period</span>
        </span>
        <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>

      {open ? (
        <>
          <div className="flex items-center gap-2 px-2 py-2">
            <label className="flex h-7 min-w-0 flex-1 items-center gap-2 rounded-md bg-card px-2.5 ring-1 ring-border/70 focus-within:ring-2 focus-within:ring-ring">
              <Search className="size-3.5 flex-none text-muted-foreground" />
              <input
                type="search"
                aria-label="Search sessions"
                placeholder="Search sessions"
                value={query}
                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                onChange={(event) => {
                  setQuery(event.target.value);
                  setOffset(0);
                }}
              />
            </label>
            <Select
              items={sourceFilters}
              value={sourceId ?? "all"}
              onValueChange={(value) => {
                setSourceId(value === "all" ? null : (value as UsageSourceId));
                setOffset(0);
              }}
            >
              <SelectTrigger aria-label="Filter sessions by provider" className="h-7 w-36 bg-card">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {Object.entries(sourceFilters).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          {failed ? (
            <p className="px-3 py-2 text-sm text-destructive">Could not load sessions. Change a filter or try again.</p>
          ) : null}

          <Card className="overflow-x-auto">
            <table className="w-full table-fixed text-sm">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="w-[46%] px-3 py-1.5 text-left font-medium">Session</th>
                  {sessionSorts.map((entry) => (
                    <th
                      key={entry.id}
                      className="px-1 py-1 text-right font-medium"
                      aria-sort={sort === entry.id ? "descending" : "none"}
                    >
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 whitespace-nowrap hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        onClick={() => {
                          setSort(entry.id);
                          setOffset(0);
                        }}
                      >
                        {entry.label}
                        <ArrowDown className={cn("size-3", sort === entry.id ? "opacity-100" : "opacity-25")} />
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className={cn(loading && page && "opacity-60")}>
                {page?.rows.map((row) => (
                  <tr key={row.key} className="border-b border-border/60 last:border-0" data-usage-session={row.key}>
                    <td className="px-3 py-2">
                      <span className="block truncate font-mono text-xs" title={row.label}>
                        {row.label}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {[
                          row.sourceIds.map((id) => sourceFilters[id]).join(", "),
                          row.projectLabel ?? "Unknown project",
                        ].join(" · ")}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums text-muted-foreground">
                      {row.endedAt ? lastActiveDate.format(new Date(row.endedAt)) : "—"}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatUsageTokens(usageTotalTokens(row))}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatUsageCost(row.costUsd)}
                      {row.costStatus === "partial" ? "+" : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!page && loading ? (
              <p className="flex h-20 items-center justify-center text-sm text-muted-foreground">Loading sessions…</p>
            ) : page && page.rows.length === 0 ? (
              <p className="flex h-16 items-center justify-center text-sm text-muted-foreground">No sessions found.</p>
            ) : null}
          </Card>

          <div className="flex items-center justify-between px-2 py-2">
            <span className="text-xs tabular-nums text-muted-foreground" data-usage-session-range="">
              {total === 0 ? "0" : `${offset + 1}–${Math.min(offset + sessionPageSize, total)}`} of{" "}
              {total.toLocaleString()}
            </span>
            <div className="flex gap-1">
              <Button
                variant="outline"
                size="icon-xs"
                className="rounded-md"
                aria-label="Previous page"
                disabled={offset === 0 || loading}
                onClick={() => setOffset(Math.max(0, offset - sessionPageSize))}
              >
                <ChevronLeft className="size-3.5" />
              </Button>
              <Button
                variant="outline"
                size="icon-xs"
                className="rounded-md"
                aria-label="Next page"
                disabled={page?.nextOffset == null || loading}
                onClick={() => setOffset(page?.nextOffset ?? offset)}
              >
                <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        </>
      ) : null}
    </Frame>
  );
}

function Sources({ overview, loading }: { overview: UsageOverview; loading: boolean }): React.JSX.Element {
  const detected = overview.sources.filter((source) => source.detected).length;
  const priced = Number.isNaN(Date.parse(overview.pricing.fetchedAt))
    ? null
    : snapshotDate.format(new Date(overview.pricing.fetchedAt));
  return (
    <footer className="flex flex-col gap-2 text-xs font-normal text-muted-foreground" data-usage-section="sources">
      <div className="flex justify-between gap-3">
        <span>
          {detected} {detected === 1 ? "source" : "sources"} detected
        </span>
        <span>{loading ? "Updating…" : `Updated ${updatedTime.format(new Date(overview.generatedAt))}`}</span>
      </div>
      <ul className="flex flex-col gap-1">
        {overview.sources.map((source) => (
          <li key={source.id} data-usage-source-status={source.id}>
            <span className="font-medium text-foreground/80">{source.label}</span>:{" "}
            {source.recordCount.toLocaleString()} usage records kept
            {source.warning ? `. ${source.warning}` : ""}
          </li>
        ))}
      </ul>
      <p>
        Usage is read from this computer only: Roder&apos;s own analytics, and the session logs Claude Code and Codex
        write. Usage records are never sent anywhere. Plan limits are asked from Anthropic and OpenAI with the Claude
        Code and Codex logins on this computer. Costs use the bundled OpenRouter price list
        {priced ? ` from ${priced}` : ""}; subscriptions, tiered rates and fast-mode surcharges are not modelled.
      </p>
    </footer>
  );
}
