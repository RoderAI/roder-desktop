import { useId, useState } from "react";
import { ChevronDown, ChevronRight, ClipboardList, Search, UserMinus, X } from "lucide-react";
import {
  buildOwnerGroups,
  buildOwnerIndexes,
  buildStatusGroups,
  collectIssueOwnerHandles,
  filterPillClass,
  filterSwarmIssues,
  formatChannel,
  formatHandle,
  formatIssueKey,
  issueSourceLabel,
  normalizeHandle,
  resolveIssueOwner,
  STATUS_PRIORITY_ORDER,
  UNASSIGNED_FILTER,
  type OwnerIssueGroup,
  type StatusIssueGroup,
} from "@/components/swarm/swarm-board-helpers";
import { SwarmIssueDetail } from "@/components/swarm/swarm-issue-detail";
import { formatOwnerDisplayLabel, issueStatusLabel, ownerAccent } from "@/components/swarm/swarm-ui-format";
import {
  SwarmEmptyState,
  SwarmIssueStatusIcon,
  SwarmMetaChip,
  SwarmOwnerBadge,
  SwarmOwnerChip,
  SwarmStatusPill,
} from "@/components/swarm/swarm-ui-shared";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { cn } from "@/lib/utils";
import type { SwarmIssue, SwarmIssueStatus, SwarmOwner, SwarmOwnerRole, SwarmSnapshot } from "@/types/swarm";

export type SwarmIssuesTabProps = {
  snapshot: SwarmSnapshot;
  ownerFilter: string | null;
  selectedIssueId: string | null;
  initialGroupMode?: IssueGroupMode;
  onOwnerFilterChange: (ownerHandle: string | null) => void;
  onSelectIssue: (issueId: string | null) => void;
  onInspectOwner: (ownerId: string) => void;
};

type IssueGroupMode = "status" | "owner" | "board";

const WORKER_ROLE: SwarmOwnerRole = "worker";
const CORE_KANBAN_STATUSES: readonly SwarmIssueStatus[] = ["in_progress", "open", "completed"];

function buildKanbanColumns(issues: SwarmIssue[]): StatusIssueGroup[] {
  const byStatus = new Map<SwarmIssueStatus, SwarmIssue[]>();
  for (const status of STATUS_PRIORITY_ORDER) {
    byStatus.set(status, []);
  }
  for (const issue of issues) {
    byStatus.get(issue.status)?.push(issue);
  }
  const nonEmptyCount = STATUS_PRIORITY_ORDER.filter((status) => (byStatus.get(status)?.length ?? 0) > 0).length;
  const columns: StatusIssueGroup[] = [];
  for (const status of STATUS_PRIORITY_ORDER) {
    const groupIssues = byStatus.get(status) ?? [];
    const includeEmptyCore = nonEmptyCount < 3 && CORE_KANBAN_STATUSES.includes(status);
    if (groupIssues.length > 0 || includeEmptyCore) {
      columns.push({ status, issues: groupIssues });
    }
  }
  return columns;
}

export function SwarmIssuesTab({
  snapshot,
  ownerFilter,
  selectedIssueId,
  initialGroupMode = "status",
  onOwnerFilterChange,
  onSelectIssue,
  onInspectOwner,
}: SwarmIssuesTabProps): React.JSX.Element {
  const groupsId = useId();
  const [query, setQuery] = useState("");
  const [groupMode, setGroupMode] = useState<IssueGroupMode>(initialGroupMode);
  const [groupExpandedOverrides, setGroupExpandedOverrides] = useState<Partial<Record<SwarmIssueStatus, boolean>>>({});

  const { ownerById, ownerByHandle } = buildOwnerIndexes(snapshot.owners);
  const selectedIssue = selectedIssueId
    ? (snapshot.issues.find((issue) => issue.id === selectedIssueId) ?? null)
    : null;

  if (selectedIssue) {
    return (
      <SwarmIssueDetail
        issue={selectedIssue}
        owner={resolveIssueOwner(selectedIssue, ownerById, ownerByHandle)}
        board={snapshot.board}
        onBack={() => onSelectIssue(null)}
        onInspectOwner={onInspectOwner}
      />
    );
  }

  if (snapshot.issues.length === 0) {
    return (
      <SwarmEmptyState
        icon={<ClipboardList aria-hidden="true" className="size-5 text-muted-foreground" />}
        title="No tracked issues yet"
        description="Claimable board work, team tasks, task ledger items, and delegated work will appear here with clear owners."
      />
    );
  }

  const { handles: ownerHandles, hasUnassigned } = collectIssueOwnerHandles(
    snapshot,
    ownerById,
    ownerByHandle,
    ownerFilter,
  );
  const filteredIssues = filterSwarmIssues(snapshot.issues, ownerById, ownerByHandle, ownerFilter, query);
  const hasActiveFilters = Boolean(query.trim() || ownerFilter);
  const hasActiveIssues = filteredIssues.some((issue) => issue.status !== "completed");

  function isStatusGroupExpanded(status: SwarmIssueStatus): boolean {
    if (query.trim()) return true;
    const override = groupExpandedOverrides[status];
    if (override !== undefined) return override;
    return status !== "completed" || !hasActiveIssues;
  }

  function toggleStatusGroup(status: SwarmIssueStatus): void {
    setGroupExpandedOverrides((current) => ({ ...current, [status]: !isStatusGroupExpanded(status) }));
  }

  function clearFilters(): void {
    setQuery("");
    onOwnerFilterChange(null);
  }

  return (
    <div className="space-y-3">
      <IssuesToolbar
        query={query}
        onQueryChange={setQuery}
        groupMode={groupMode}
        onGroupModeChange={setGroupMode}
        ownerByHandle={ownerByHandle}
        ownerFilter={ownerFilter}
        onOwnerFilterChange={onOwnerFilterChange}
        ownerHandles={ownerHandles}
        hasUnassigned={hasUnassigned}
      />

      {filteredIssues.length === 0 ? (
        <SwarmEmptyState
          icon={<ClipboardList aria-hidden="true" className="size-5 text-muted-foreground" />}
          title="No matching issues"
          description="No swarm issues match your current search or owner filter."
          action={
            hasActiveFilters ? (
              <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : undefined
          }
        />
      ) : groupMode === "status" ? (
        <IssuesByStatusList
          statusGroups={buildStatusGroups(filteredIssues)}
          groupsId={groupsId}
          isStatusGroupExpanded={isStatusGroupExpanded}
          onToggleStatusGroup={toggleStatusGroup}
          ownerById={ownerById}
          ownerByHandle={ownerByHandle}
          onSelectIssue={onSelectIssue}
          onInspectOwner={onInspectOwner}
          onOwnerFilterChange={onOwnerFilterChange}
        />
      ) : groupMode === "board" ? (
        <IssuesKanbanBoard
          columns={buildKanbanColumns(filteredIssues)}
          ownerById={ownerById}
          ownerByHandle={ownerByHandle}
          onSelectIssue={onSelectIssue}
          onInspectOwner={onInspectOwner}
          onOwnerFilterChange={onOwnerFilterChange}
        />
      ) : (
        <IssuesByOwnerList
          ownerGroups={buildOwnerGroups(filteredIssues, snapshot.owners, ownerById, ownerByHandle)}
          onSelectIssue={onSelectIssue}
          onInspectOwner={onInspectOwner}
        />
      )}
    </div>
  );
}

function IssuesToolbar({
  query,
  onQueryChange,
  groupMode,
  onGroupModeChange,
  ownerByHandle,
  ownerFilter,
  onOwnerFilterChange,
  ownerHandles,
  hasUnassigned,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  groupMode: IssueGroupMode;
  onGroupModeChange: (mode: IssueGroupMode) => void;
  ownerByHandle: Map<string, SwarmOwner>;
  ownerFilter: string | null;
  onOwnerFilterChange: (ownerHandle: string | null) => void;
  ownerHandles: string[];
  hasUnassigned: boolean;
}): React.JSX.Element {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <InputGroup className="h-8 min-w-36 flex-1 bg-card shadow-none ring-border/70">
          <InputGroupAddon>
            <Search aria-hidden="true" className="size-3.5 text-muted-foreground" />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Search swarm issues"
            placeholder="Search issues, #keys, or @owners…"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
          />
          {query ? (
            <InputGroupAddon align="inline-end">
              <InputGroupButton aria-label="Clear issue search" onClick={() => onQueryChange("")}>
                <X aria-hidden="true" className="size-3.5" />
              </InputGroupButton>
            </InputGroupAddon>
          ) : null}
        </InputGroup>

        <IssueGroupToggle groupMode={groupMode} onGroupModeChange={onGroupModeChange} />
      </div>

      <IssuesOwnerFilterRow
        ownerByHandle={ownerByHandle}
        ownerFilter={ownerFilter}
        onOwnerFilterChange={onOwnerFilterChange}
        ownerHandles={ownerHandles}
        hasUnassigned={hasUnassigned}
      />
    </div>
  );
}

function IssueGroupToggle({
  groupMode,
  onGroupModeChange,
}: {
  groupMode: IssueGroupMode;
  onGroupModeChange: (mode: IssueGroupMode) => void;
}): React.JSX.Element {
  const options: readonly { id: IssueGroupMode; label: string }[] = [
    { id: "status", label: "Status" },
    { id: "owner", label: "Owner" },
    { id: "board", label: "Kanban" },
  ];

  return (
    <div
      role="group"
      aria-label="Group issues"
      className="inline-flex h-8 shrink-0 items-center rounded-lg bg-muted/40 p-0.5 ring-1 ring-border/60"
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={groupMode === option.id}
          onClick={() => onGroupModeChange(option.id)}
          className={cn(
            "inline-flex h-7 items-center rounded-md px-2 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
            groupMode === option.id
              ? "bg-card font-semibold text-foreground ring-1 ring-border/70"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function IssuesOwnerFilterRow({
  ownerByHandle,
  ownerFilter,
  onOwnerFilterChange,
  ownerHandles,
  hasUnassigned,
}: {
  ownerByHandle: Map<string, SwarmOwner>;
  ownerFilter: string | null;
  onOwnerFilterChange: (ownerHandle: string | null) => void;
  ownerHandles: string[];
  hasUnassigned: boolean;
}): React.JSX.Element | null {
  if (ownerHandles.length === 0 && !hasUnassigned) return null;
  const normalizedOwnerFilter = ownerFilter ? normalizeHandle(ownerFilter).toLowerCase() : null;

  return (
    <div role="group" aria-label="Filter issues by owner" className="flex flex-wrap items-center gap-1">
      <button
        type="button"
        aria-pressed={ownerFilter === null}
        onClick={() => onOwnerFilterChange(null)}
        className={filterPillClass(ownerFilter === null)}
      >
        All
      </button>
      {hasUnassigned ? (
        <button
          type="button"
          aria-pressed={normalizedOwnerFilter === UNASSIGNED_FILTER}
          onClick={() => onOwnerFilterChange(normalizedOwnerFilter === UNASSIGNED_FILTER ? null : UNASSIGNED_FILTER)}
          className={filterPillClass(normalizedOwnerFilter === UNASSIGNED_FILTER)}
        >
          Unassigned
        </button>
      ) : null}
      {ownerHandles.map((handle) => {
        const active = normalizedOwnerFilter === handle.toLowerCase();
        const owner = ownerByHandle.get(handle.toLowerCase());
        const role = owner?.role ?? (handle.toLowerCase() === "coordinator" ? "coordinator" : "worker");
        const accent = ownerAccent(handle, role);
        const label = formatOwnerDisplayLabel(owner?.name, handle);
        return (
          <button
            key={handle}
            type="button"
            title={`${label} (${formatHandle(handle)})`}
            aria-pressed={active}
            onClick={() => onOwnerFilterChange(active ? null : handle)}
            className={filterPillClass(active)}
          >
            <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", accent.dotClass)} />
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
}

function IssuesByStatusList({
  statusGroups,
  groupsId,
  isStatusGroupExpanded,
  onToggleStatusGroup,
  ownerById,
  ownerByHandle,
  onSelectIssue,
  onInspectOwner,
  onOwnerFilterChange,
}: {
  statusGroups: StatusIssueGroup[];
  groupsId: string;
  isStatusGroupExpanded: (status: SwarmIssueStatus) => boolean;
  onToggleStatusGroup: (status: SwarmIssueStatus) => void;
  ownerById: Map<string, SwarmOwner>;
  ownerByHandle: Map<string, SwarmOwner>;
  onSelectIssue: (issueId: string) => void;
  onInspectOwner: (ownerId: string) => void;
  onOwnerFilterChange: (ownerHandle: string | null) => void;
}): React.JSX.Element {
  return (
    <div className="space-y-3">
      {statusGroups.map((group) => {
        const expanded = isStatusGroupExpanded(group.status);
        return (
          <section key={group.status} aria-label={`${issueStatusLabel(group.status)} issues`} className="space-y-1">
            <h3>
              <button
                type="button"
                aria-expanded={expanded}
                aria-controls={`${groupsId}-${group.status}`}
                onClick={() => onToggleStatusGroup(group.status)}
                className="flex h-7 w-full items-center gap-2 rounded-lg px-1.5 text-left text-base font-medium outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
              >
                {expanded ? (
                  <ChevronDown aria-hidden="true" className="size-3.5 text-muted-foreground" />
                ) : (
                  <ChevronRight aria-hidden="true" className="size-3.5 text-muted-foreground" />
                )}
                <SwarmIssueStatusIcon status={group.status} />
                <span>{issueStatusLabel(group.status)}</span>
                <span className="font-mono text-sm text-muted-foreground">{group.issues.length}</span>
              </button>
            </h3>
            <ul
              id={`${groupsId}-${group.status}`}
              hidden={!expanded}
              className="divide-y divide-border/50 overflow-hidden rounded-xl bg-card ring-1 ring-border/65"
            >
              {group.issues.map((issue) => (
                <IssueRowByStatus
                  key={issue.id}
                  issue={issue}
                  owner={resolveIssueOwner(issue, ownerById, ownerByHandle)}
                  onSelect={() => onSelectIssue(issue.id)}
                  onInspectOwner={onInspectOwner}
                  onOwnerFilterChange={onOwnerFilterChange}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function IssueRowTag({ issue }: { issue: SwarmIssue }): React.JSX.Element | null {
  if (issue.channel) {
    return (
      <SwarmMetaChip mono className="max-w-24 shrink-0">
        <span className="truncate">{formatChannel(issue.channel)}</span>
      </SwarmMetaChip>
    );
  }
  if (issue.source !== "delegation") {
    return (
      <SwarmMetaChip className="max-w-24 shrink-0">
        <span className="truncate">{issueSourceLabel(issue.source)}</span>
      </SwarmMetaChip>
    );
  }
  return null;
}

function IssueRowByStatus({
  issue,
  owner,
  onSelect,
  onInspectOwner,
  onOwnerFilterChange,
}: {
  issue: SwarmIssue;
  owner: SwarmOwner | null;
  onSelect: () => void;
  onInspectOwner: (ownerId: string) => void;
  onOwnerFilterChange: (ownerHandle: string | null) => void;
}): React.JSX.Element {
  return (
    <li className="flex min-w-0 items-center gap-2 px-3 py-2 transition-colors hover:bg-accent/45">
      <button
        type="button"
        onClick={onSelect}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-md py-0.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <SwarmIssueStatusIcon status={issue.status} />
        <span className="shrink-0 font-mono text-sm text-muted-foreground">{formatIssueKey(issue.key)}</span>
        <span className="min-w-0 flex-1 truncate text-base font-medium text-foreground">{issue.title}</span>
        <IssueRowTag issue={issue} />
      </button>

      <IssueRowOwnerChip
        issue={issue}
        owner={owner}
        onInspectOwner={onInspectOwner}
        onOwnerFilterChange={onOwnerFilterChange}
      />
    </li>
  );
}

function IssueRowOwnerChip({
  issue,
  owner,
  onInspectOwner,
  onOwnerFilterChange,
}: {
  issue: SwarmIssue;
  owner: SwarmOwner | null;
  onInspectOwner: (ownerId: string) => void;
  onOwnerFilterChange: (ownerHandle: string | null) => void;
}): React.JSX.Element {
  if (owner) {
    return (
      <SwarmOwnerChip
        handle={owner.handle}
        name={owner.name}
        role={owner.role}
        title={`Inspect owner ${formatHandle(owner.handle)}`}
        onClick={() => onInspectOwner(owner.id)}
      />
    );
  }

  const fallbackHandle = issue.ownerHandle?.trim() ?? "";
  if (fallbackHandle) {
    return (
      <SwarmOwnerChip
        handle={fallbackHandle}
        name={issue.ownerName ?? undefined}
        role={WORKER_ROLE}
        title={`Filter by ${formatHandle(fallbackHandle)}`}
        onClick={() => onOwnerFilterChange(normalizeHandle(fallbackHandle))}
      />
    );
  }

  return (
    <button
      type="button"
      onClick={() => onOwnerFilterChange(UNASSIGNED_FILTER)}
      className="inline-flex h-6 max-w-44 shrink-0 items-center gap-1.5 rounded-md bg-secondary/50 px-2 text-sm font-medium text-muted-foreground ring-1 ring-inset ring-border/70 transition-colors outline-none hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="truncate">Unassigned</span>
    </button>
  );
}

function IssuesKanbanBoard({
  columns,
  ownerById,
  ownerByHandle,
  onSelectIssue,
  onInspectOwner,
  onOwnerFilterChange,
}: {
  columns: StatusIssueGroup[];
  ownerById: Map<string, SwarmOwner>;
  ownerByHandle: Map<string, SwarmOwner>;
  onSelectIssue: (issueId: string) => void;
  onInspectOwner: (ownerId: string) => void;
  onOwnerFilterChange: (ownerHandle: string | null) => void;
}): React.JSX.Element {
  return (
    <div aria-label="Kanban board" className="flex gap-2.5 overflow-x-auto pb-2">
      {columns.map((column) => (
        <section
          key={column.status}
          aria-label={`${issueStatusLabel(column.status)} column`}
          className="flex w-56 shrink-0 flex-col gap-2 rounded-xl bg-muted/25 p-2 ring-1 ring-border/55 dark:bg-card/40"
        >
          <header className="flex items-center gap-1.5 px-1 py-0.5">
            <SwarmIssueStatusIcon status={column.status} />
            <h3 className="text-sm font-semibold text-foreground">{issueStatusLabel(column.status)}</h3>
            <span className="ml-auto font-mono text-xs tabular-nums text-muted-foreground">{column.issues.length}</span>
          </header>

          {column.issues.length > 0 ? (
            <ul className="space-y-1.5">
              {column.issues.map((issue) => (
                <li key={issue.id}>
                  <KanbanIssueCard
                    issue={issue}
                    owner={resolveIssueOwner(issue, ownerById, ownerByHandle)}
                    onSelect={() => onSelectIssue(issue.id)}
                    onInspectOwner={onInspectOwner}
                    onOwnerFilterChange={onOwnerFilterChange}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex min-h-16 items-center justify-center rounded-lg border border-dashed border-border/60 px-2 py-3 text-xs font-normal text-muted-foreground">
              No {issueStatusLabel(column.status).toLowerCase()} issues
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

function KanbanIssueCard({
  issue,
  owner,
  onSelect,
  onInspectOwner,
  onOwnerFilterChange,
}: {
  issue: SwarmIssue;
  owner: SwarmOwner | null;
  onSelect: () => void;
  onInspectOwner: (ownerId: string) => void;
  onOwnerFilterChange: (ownerHandle: string | null) => void;
}): React.JSX.Element {
  return (
    <div className="rounded-lg bg-card p-2.5 ring-1 ring-border/65 transition-colors hover:ring-border">
      <button
        type="button"
        onClick={onSelect}
        className="block w-full text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-xs text-muted-foreground">{formatIssueKey(issue.key)}</span>
          {issue.channel ? (
            <SwarmMetaChip mono className="max-w-24 text-xs">
              <span className="truncate">{formatChannel(issue.channel)}</span>
            </SwarmMetaChip>
          ) : null}
        </div>
        <p className="mt-1 line-clamp-2 text-sm font-medium text-foreground">{issue.title}</p>
      </button>
      <div className="mt-2 flex items-center justify-between gap-1.5">
        <IssueRowOwnerChip
          issue={issue}
          owner={owner}
          onInspectOwner={onInspectOwner}
          onOwnerFilterChange={onOwnerFilterChange}
        />
      </div>
    </div>
  );
}

function IssuesByOwnerList({
  ownerGroups,
  onSelectIssue,
  onInspectOwner,
}: {
  ownerGroups: OwnerIssueGroup[];
  onSelectIssue: (issueId: string) => void;
  onInspectOwner: (ownerId: string) => void;
}): React.JSX.Element {
  return (
    <div className="space-y-2.5">
      {ownerGroups.map((group) => (
        <section
          key={group.key}
          aria-label={group.owner ? `${group.owner.name} issues` : "Unassigned issues"}
          className="overflow-hidden rounded-xl bg-card ring-1 ring-border/65"
        >
          <header className="flex items-center gap-2 border-b border-border/55 bg-muted/25 px-3 py-2">
            <OwnerGroupHeaderContent group={group} onInspectOwner={onInspectOwner} />
            <span className="ml-auto shrink-0 font-mono text-sm text-muted-foreground">{group.issues.length}</span>
          </header>

          <ul className="divide-y divide-border/50">
            {group.issues.map((issue) => (
              <li key={issue.id}>
                <button
                  type="button"
                  onClick={() => onSelectIssue(issue.id)}
                  className="flex w-full min-w-0 items-center gap-2.5 px-3 py-2 text-left transition-colors outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <SwarmIssueStatusIcon status={issue.status} />
                  <span className="shrink-0 font-mono text-sm text-muted-foreground">{formatIssueKey(issue.key)}</span>
                  <span className="min-w-0 flex-1 truncate text-base font-medium text-foreground">{issue.title}</span>
                  <IssueRowTag issue={issue} />
                  <span className="shrink-0 text-sm text-muted-foreground">{issueStatusLabel(issue.status)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function OwnerGroupHeaderContent({
  group,
  onInspectOwner,
}: {
  group: OwnerIssueGroup;
  onInspectOwner: (ownerId: string) => void;
}): React.JSX.Element {
  if (group.owner) {
    const owner = group.owner;
    return (
      <>
        <SwarmOwnerBadge handle={owner.handle} name={owner.name} role={owner.role} status={owner.status} size="sm" />
        <button
          type="button"
          onClick={() => onInspectOwner(owner.id)}
          className="flex min-w-0 items-center gap-1.5 rounded-md px-1 py-0.5 text-left outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="truncate text-base font-medium text-foreground">{owner.name}</span>
          <span className="shrink-0 font-mono text-sm text-muted-foreground">{formatHandle(owner.handle)}</span>
        </button>
        <SwarmStatusPill status={owner.status} />
      </>
    );
  }

  if (group.fallbackHandle) {
    return (
      <>
        <SwarmOwnerBadge
          handle={group.fallbackHandle}
          name={group.fallbackName ?? group.fallbackHandle}
          role={WORKER_ROLE}
          size="sm"
        />
        <span className="truncate text-base font-medium text-foreground">
          {group.fallbackName ?? group.fallbackHandle}
        </span>
        <span className="shrink-0 font-mono text-sm text-muted-foreground">{formatHandle(group.fallbackHandle)}</span>
      </>
    );
  }

  return (
    <>
      <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-muted/60 text-muted-foreground">
        <UserMinus aria-hidden="true" className="size-3.5" />
      </span>
      <span className="text-base font-medium text-foreground">Unassigned</span>
    </>
  );
}
