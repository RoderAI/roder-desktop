import type * as React from "react";
import { AlertCircle, ArrowRight, Layers, MessageSquare, Network } from "lucide-react";
import { SwarmTopologySection } from "@/components/swarm/swarm-topology";
import {
  formatSwarmTime,
  isIssueAttentionStatus,
  isOwnerAttentionStatus,
  issueStatusLabel,
  ownerAccent,
  ownerStatusLabel,
} from "@/components/swarm/swarm-ui-format";
import {
  SwarmEmptyState,
  SwarmIssueStatusIcon,
  SwarmMetaChip,
  SwarmOwnerBadge,
  SwarmOwnerChip,
} from "@/components/swarm/swarm-ui-shared";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type {
  SwarmBoardEntry,
  SwarmIssue,
  SwarmIssueStatus,
  SwarmOverviewCounts,
  SwarmOwner,
  SwarmProgressState,
  SwarmSnapshot,
  SwarmTabId,
} from "@/types/swarm";

export type SwarmOverviewTabProps = {
  snapshot: SwarmSnapshot;
  onShowTab: (tab: SwarmTabId) => void;
  onInspectOwner: (ownerId: string) => void;
  onOpenIssue: (issueId: string) => void;
};

const ISSUE_BREAKDOWN_ORDER: SwarmIssueStatus[] = ["blocked", "in_progress", "open", "failed", "completed"];

const ISSUE_PRIORITY_RANK: Record<SwarmIssueStatus, number> = {
  blocked: 0,
  in_progress: 1,
  open: 2,
  failed: 3,
  completed: 4,
};

function countStatusMap(counts: SwarmOverviewCounts): Record<SwarmIssueStatus, number> {
  return {
    blocked: counts.issuesBlocked,
    in_progress: counts.issuesInProgress,
    open: counts.issuesOpen,
    failed: counts.issuesFailed,
    completed: counts.issuesCompleted,
  };
}

function selectFeaturedIssues(issues: SwarmIssue[]): SwarmIssue[] {
  return [...issues]
    .sort((a, b) => {
      const rankDiff = ISSUE_PRIORITY_RANK[a.status] - ISSUE_PRIORITY_RANK[b.status];
      if (rankDiff !== 0) return rankDiff;
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    })
    .slice(0, 4);
}

function selectRecentBoardEntries(board: SwarmBoardEntry[]): SwarmBoardEntry[] {
  const substantive = board.filter((entry) => entry.kind !== "lifecycle");
  const pool = substantive.length > 0 ? substantive : board;
  return [...pool].sort((a, b) => b.seq - a.seq).slice(0, 3);
}

function positiveProgressClass(status: SwarmIssueStatus): string | null {
  switch (status) {
    case "completed":
      return "bg-tone-success/75";
    case "in_progress":
      return "bg-tone-info/65";
    case "blocked":
      return "bg-tone-warning/70";
    case "open":
    case "failed":
      return null;
  }
}

function attentionIssueDetail(issue: SwarmIssue): string | null {
  const evidence = issue.evidence?.trim();
  if (evidence) {
    return evidence;
  }
  const description = issue.description?.trim();
  if (!description) {
    return null;
  }
  const title = issue.title.trim();
  if (description === title) {
    return null;
  }
  const hadEllipsis = /(?:\.\.\.|…)+$/u.test(title);
  const titlePrefix = title.replace(/(?:\.\.\.|…)+$/u, "").trim();
  if (titlePrefix && description.startsWith(titlePrefix)) {
    let sliceAt = titlePrefix.length;
    if (hadEllipsis && /\S/u.test(description[sliceAt] ?? "")) {
      const lastSpace = titlePrefix.lastIndexOf(" ");
      if (lastSpace > 0) {
        sliceAt = lastSpace;
      }
    }
    const remainder = description
      .slice(sliceAt)
      .replace(/^[\s….:—-]+/u, "")
      .trim();
    return remainder || null;
  }
  return description;
}

export function SwarmOverviewTab({
  snapshot,
  onShowTab,
  onInspectOwner,
  onOpenIssue,
}: SwarmOverviewTabProps): React.JSX.Element {
  if (!snapshot.hasSwarmData) {
    return (
      <SwarmEmptyState
        icon={<Network />}
        title="No swarm activity yet"
        description="Enable Agent Swarm mode or delegate tasks to see the coordinator topology, message board, issues, and active owners."
      />
    );
  }

  const attentionOwners = snapshot.owners.filter((owner) => isOwnerAttentionStatus(owner.status));
  const attentionIssues = snapshot.issues.filter((issue) => isIssueAttentionStatus(issue.status));
  const ownerByHandle = new Map(snapshot.owners.map((owner) => [owner.handle.toLowerCase(), owner]));

  return (
    <div className="space-y-4">
      <SwarmTelemetryStrip counts={snapshot.counts} onShowTab={onShowTab} />

      {snapshot.progress && snapshot.progress.total > 0 ? <SwarmFanoutProgress progress={snapshot.progress} /> : null}

      {attentionOwners.length > 0 || attentionIssues.length > 0 ? (
        <SwarmAttentionSection
          owners={attentionOwners}
          issues={attentionIssues}
          ownerByHandle={ownerByHandle}
          onInspectOwner={onInspectOwner}
          onOpenIssue={onOpenIssue}
        />
      ) : null}

      <SwarmTopologySection
        owners={snapshot.owners}
        onInspectOwner={onInspectOwner}
        onShowAllOwners={() => onShowTab("owners")}
      />

      <SwarmIssuesBreakdown
        counts={snapshot.counts}
        issues={snapshot.issues}
        ownerByHandle={ownerByHandle}
        onShowIssues={() => onShowTab("issues")}
        onOpenIssue={onOpenIssue}
      />

      <SwarmRecentBoardSection
        board={snapshot.board}
        ownerByHandle={ownerByHandle}
        onShowBoard={() => onShowTab("board")}
      />
    </div>
  );
}

function SwarmTelemetryStrip({
  counts,
  onShowTab,
}: {
  counts: SwarmOverviewCounts;
  onShowTab: (tab: SwarmTabId) => void;
}): React.JSX.Element {
  const activeIssueCount = counts.issuesOpen + counts.issuesInProgress + counts.issuesBlocked;
  const statusCounts = countStatusMap(counts);

  return (
    <section aria-label="Swarm summary" className="overflow-hidden rounded-xl bg-card ring-1 ring-border/65">
      <div className="grid grid-cols-4 divide-x divide-border/50">
        <TelemetryCell
          label="Active"
          value={`${counts.ownersActive}/${counts.ownersTotal}`}
          dotClass={counts.ownersActive > 0 ? "bg-tone-success animate-pulse" : undefined}
          onClick={() => onShowTab("owners")}
        />
        <TelemetryCell
          label="Issues"
          value={String(activeIssueCount)}
          dotClass={
            counts.issuesBlocked > 0 ? "bg-tone-warning" : counts.issuesInProgress > 0 ? "bg-tone-info/80" : undefined
          }
          onClick={() => onShowTab("issues")}
        />
        <TelemetryCell
          label="Done"
          value={`${counts.issuesCompleted}/${counts.issuesTotal}`}
          dotClass={
            counts.issuesTotal > 0 && counts.issuesCompleted === counts.issuesTotal ? "bg-tone-success/80" : undefined
          }
          onClick={() => onShowTab("issues")}
        />
        <TelemetryCell label="Board" value={String(counts.boardTotal)} onClick={() => onShowTab("board")} />
      </div>
      {counts.issuesTotal > 0 ? (
        <div
          className="flex h-1 w-full bg-muted/50 dark:bg-white/[0.05]"
          role="img"
          aria-label={`Issues breakdown: ${counts.issuesCompleted} completed, ${counts.issuesInProgress} in progress, ${counts.issuesOpen} open, ${counts.issuesBlocked} blocked, ${counts.issuesFailed} failed`}
        >
          {ISSUE_BREAKDOWN_ORDER.map((status) => {
            const count = statusCounts[status];
            const barClass = positiveProgressClass(status);
            if (count <= 0 || !barClass) return null;
            return (
              <span
                key={status}
                className={cn("h-full transition-all", barClass)}
                style={{ width: `${(count / counts.issuesTotal) * 100}%` }}
              />
            );
          })}
        </div>
      ) : null}
    </section>
  );
}

function TelemetryCell({
  label,
  value,
  dotClass,
  onClick,
}: {
  label: string;
  value: string;
  dotClass?: string;
  onClick: () => void;
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-w-0 flex-col gap-0.5 px-2.5 py-2 text-left outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {dotClass ? <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", dotClass)} /> : null}
        <span className="truncate">{label}</span>
      </span>
      <span className="font-mono text-[14px] font-semibold tabular-nums text-foreground">{value}</span>
    </button>
  );
}

function SwarmFanoutProgress({ progress }: { progress: SwarmProgressState }): React.JSX.Element {
  const pct = (value: number) => `${Math.min(100, (value / progress.total) * 100)}%`;
  const summaryParts = [
    `${progress.completed}/${progress.total} done`,
    progress.failed > 0 ? `${progress.failed} failed` : null,
    progress.aborted > 0 ? `${progress.aborted} aborted` : null,
  ].filter(Boolean);

  return (
    <section aria-label="Swarm execution progress" className="rounded-xl bg-card px-3 py-2 ring-1 ring-border/65">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <span
            aria-hidden="true"
            className={cn(
              "size-1.5 rounded-full",
              progress.active ? "animate-pulse bg-tone-success" : "bg-muted-foreground/45",
            )}
          />
          Fanout progress
        </span>
        <span className="font-mono text-sm tabular-nums text-muted-foreground">{summaryParts.join(" · ")}</span>
      </div>
      <div className="mt-1.5 flex h-1 overflow-hidden rounded-full bg-muted/60" aria-hidden="true">
        {progress.completed > 0 ? (
          <span className="bg-tone-success/80" style={{ width: pct(progress.completed) }} />
        ) : null}
        {progress.failed > 0 ? <span className="bg-foreground/30" style={{ width: pct(progress.failed) }} /> : null}
        {progress.aborted > 0 ? <span className="bg-tone-warning/75" style={{ width: pct(progress.aborted) }} /> : null}
      </div>
    </section>
  );
}

function SwarmAttentionSection({
  owners,
  issues,
  ownerByHandle,
  onInspectOwner,
  onOpenIssue,
}: {
  owners: SwarmOwner[];
  issues: SwarmIssue[];
  ownerByHandle: Map<string, SwarmOwner>;
  onInspectOwner: (ownerId: string) => void;
  onOpenIssue: (issueId: string) => void;
}): React.JSX.Element {
  const hasWaitingOrBlocked =
    issues.some((issue) => issue.status === "blocked") ||
    owners.some((owner) => owner.status === "waiting_for_approval" || owner.status === "blocked");

  return (
    <section aria-label="Needs attention" className="space-y-1.5">
      <h3 className="flex items-center gap-1.5 px-0.5 text-base font-semibold text-foreground">
        <AlertCircle
          aria-hidden="true"
          className={cn("size-3.5", hasWaitingOrBlocked ? "text-tone-warning-fg/80" : "text-muted-foreground")}
        />
        Needs attention
        <span className="font-mono text-sm font-medium text-muted-foreground">{owners.length + issues.length}</span>
      </h3>
      <ul className="divide-y divide-border/50 overflow-hidden rounded-xl bg-card ring-1 ring-border/70">
        {owners.map((owner) => (
          <AttentionOwnerRow key={`attention-owner:${owner.id}`} owner={owner} onInspectOwner={onInspectOwner} />
        ))}
        {issues.map((issue) => {
          const resolvedOwner = issue.ownerHandle ? ownerByHandle.get(issue.ownerHandle.toLowerCase()) : undefined;
          return (
            <AttentionIssueRow
              key={`attention-issue:${issue.id}`}
              issue={issue}
              ownerName={resolvedOwner?.name ?? issue.ownerName}
              ownerRole={resolvedOwner?.role ?? "worker"}
              onOpenIssue={onOpenIssue}
            />
          );
        })}
      </ul>
    </section>
  );
}

function AttentionOwnerRow({
  owner,
  onInspectOwner,
}: {
  owner: SwarmOwner;
  onInspectOwner: (ownerId: string) => void;
}): React.JSX.Element {
  const detail = owner.errorSummary || owner.latestActivity || ownerStatusLabel(owner.status);

  return (
    <li className="flex items-center gap-2.5 px-3 py-2">
      <SwarmOwnerBadge handle={owner.handle} name={owner.name} role={owner.role} status={owner.status} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-base font-medium text-foreground">{owner.name}</span>
          <span className="shrink-0 font-mono text-xs text-muted-foreground">@{owner.handle}</span>
        </div>
        <p className="mt-0.5 truncate text-sm font-normal text-muted-foreground">{detail}</p>
      </div>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-7 shrink-0 rounded-md px-2 text-sm text-muted-foreground hover:text-foreground"
        onClick={() => onInspectOwner(owner.id)}
      >
        Inspect
      </Button>
    </li>
  );
}

function AttentionIssueRow({
  issue,
  ownerName,
  ownerRole,
  onOpenIssue,
}: {
  issue: SwarmIssue;
  ownerName?: string | null;
  ownerRole: SwarmOwner["role"];
  onOpenIssue: (issueId: string) => void;
}): React.JSX.Element {
  const detail = attentionIssueDetail(issue);

  return (
    <li className="flex items-start gap-2.5 px-3 py-2">
      <SwarmIssueStatusIcon status={issue.status} className="mt-0.5" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="truncate text-base font-medium text-foreground">
          <span className="mr-1.5 font-mono text-sm text-muted-foreground">{issue.key}</span>
          {issue.title}
        </p>
        <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
          {issue.ownerHandle ? (
            <SwarmOwnerChip handle={issue.ownerHandle} name={ownerName ?? undefined} role={ownerRole} />
          ) : (
            <span className="text-xs">Unassigned</span>
          )}
          {detail ? <span className="min-w-0 truncate text-sm font-normal">{detail}</span> : null}
        </div>
      </div>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-7 shrink-0 rounded-md px-2 text-sm text-muted-foreground hover:text-foreground"
        onClick={() => onOpenIssue(issue.id)}
      >
        Open
      </Button>
    </li>
  );
}

function SwarmIssuesBreakdown({
  counts,
  issues,
  ownerByHandle,
  onShowIssues,
  onOpenIssue,
}: {
  counts: SwarmOverviewCounts;
  issues: SwarmIssue[];
  ownerByHandle: Map<string, SwarmOwner>;
  onShowIssues: () => void;
  onOpenIssue: (issueId: string) => void;
}): React.JSX.Element {
  const statusCounts = countStatusMap(counts);
  const featuredIssues = selectFeaturedIssues(issues);
  const visibleStatuses = ISSUE_BREAKDOWN_ORDER.filter((status) => statusCounts[status] > 0);

  return (
    <section aria-label="Issues breakdown" className="space-y-2">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <h3 className="flex items-center gap-1.5 text-base font-semibold text-foreground">
          <Layers aria-hidden="true" className="size-3.5 text-muted-foreground" />
          Issues
          <span className="font-mono text-sm font-medium text-muted-foreground">{counts.issuesTotal}</span>
        </h3>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 rounded-md px-2 text-sm text-muted-foreground hover:text-foreground"
          onClick={onShowIssues}
        >
          View issues
        </Button>
      </div>

      {counts.issuesTotal > 0 ? (
        <div className="space-y-2">
          {visibleStatuses.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {visibleStatuses.map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={onShowIssues}
                  className="inline-flex items-center gap-1.5 rounded-full bg-card px-2 py-0.5 text-sm font-medium text-foreground ring-1 ring-border/60 outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <SwarmIssueStatusIcon status={status} />
                  <span>{issueStatusLabel(status)}</span>
                  <span className="font-mono text-xs tabular-nums text-muted-foreground">{statusCounts[status]}</span>
                </button>
              ))}
            </div>
          ) : null}

          {featuredIssues.length > 0 ? (
            <ul className="divide-y divide-border/50 overflow-hidden rounded-xl bg-card ring-1 ring-border/65">
              {featuredIssues.map((issue) => {
                const resolvedOwner = issue.ownerHandle
                  ? ownerByHandle.get(issue.ownerHandle.toLowerCase())
                  : undefined;
                return (
                  <li key={issue.id}>
                    <button
                      type="button"
                      onClick={() => onOpenIssue(issue.id)}
                      className="flex w-full min-w-0 items-center gap-2 px-3 py-2 text-left outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <SwarmIssueStatusIcon status={issue.status} />
                      <span className="shrink-0 font-mono text-sm text-muted-foreground">{issue.key}</span>
                      <span className="min-w-0 flex-1 truncate text-base font-medium text-foreground">
                        {issue.title}
                      </span>
                      {issue.ownerHandle ? (
                        <SwarmOwnerChip
                          handle={issue.ownerHandle}
                          name={resolvedOwner?.name ?? issue.ownerName ?? undefined}
                          role={resolvedOwner?.role ?? "worker"}
                        />
                      ) : (
                        <SwarmMetaChip mono className="shrink-0">
                          unassigned
                        </SwarmMetaChip>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      ) : (
        <p className="rounded-xl bg-muted/30 px-3 py-2.5 text-sm font-normal text-muted-foreground">
          No issues or delegated tasks recorded yet.
        </p>
      )}
    </section>
  );
}

function SwarmRecentBoardSection({
  board,
  ownerByHandle,
  onShowBoard,
}: {
  board: SwarmBoardEntry[];
  ownerByHandle: Map<string, SwarmOwner>;
  onShowBoard: () => void;
}): React.JSX.Element {
  const recentBoard = selectRecentBoardEntries(board);

  return (
    <section aria-label="Latest board activity" className="space-y-2">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <h3 className="flex items-center gap-1.5 text-base font-semibold text-foreground">
          <MessageSquare aria-hidden="true" className="size-3.5 text-muted-foreground" />
          Latest board activity
        </h3>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 rounded-md px-2 text-sm text-muted-foreground hover:text-foreground"
          onClick={onShowBoard}
        >
          View board
        </Button>
      </div>

      {recentBoard.length > 0 ? (
        <ul className="divide-y divide-border/50 overflow-hidden rounded-xl bg-card ring-1 ring-border/65">
          {recentBoard.map((entry) => (
            <RecentBoardRow
              key={entry.id}
              entry={entry}
              fromRole={ownerByHandle.get(entry.fromHandle.toLowerCase())?.role ?? "worker"}
              onShowBoard={onShowBoard}
            />
          ))}
        </ul>
      ) : (
        <p className="rounded-xl bg-muted/30 px-3 py-2.5 text-sm font-normal text-muted-foreground">
          No board messages recorded yet.
        </p>
      )}
    </section>
  );
}

function RecentBoardRow({
  entry,
  fromRole,
  onShowBoard,
}: {
  entry: SwarmBoardEntry;
  fromRole: SwarmOwner["role"];
  onShowBoard: () => void;
}): React.JSX.Element {
  const timeSuffix = entry.timestamp > 0 ? ` · ${formatSwarmTime(entry.timestamp)}` : "";
  const fromAccent = ownerAccent(entry.fromHandle, fromRole);

  return (
    <li>
      <button
        type="button"
        onClick={onShowBoard}
        className="block w-full min-w-0 px-3 py-2 text-left outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="flex min-w-0 items-center gap-1.5 text-sm">
          <span className={cn("truncate font-mono font-medium", fromAccent.textClass)}>@{entry.fromHandle}</span>
          {entry.toHandles.length > 0 ? (
            <>
              <ArrowRight aria-hidden="true" className="size-3 shrink-0 text-muted-foreground" />
              <span className="truncate font-mono text-muted-foreground">
                {entry.toHandles.map((handle) => `@${handle}`).join(", ")}
              </span>
            </>
          ) : null}
          {entry.channel ? (
            <SwarmMetaChip mono className="shrink-0">
              #{entry.channel}
            </SwarmMetaChip>
          ) : null}
          <span className="ml-auto shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
            #{entry.seq}
            {timeSuffix}
          </span>
        </div>
        <p className="mt-1 line-clamp-2 text-sm font-normal text-muted-foreground">{entry.text}</p>
      </button>
    </li>
  );
}
