import { useState } from "react";
import type * as React from "react";
import { Search, Users, X } from "lucide-react";
import { SwarmOwnerCard } from "@/components/swarm/swarm-owner-card";
import { isOwnerActiveStatus } from "@/components/swarm/swarm-ui-format";
import { SwarmEmptyState } from "@/components/swarm/swarm-ui-shared";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { cn } from "@/lib/utils";
import type { SwarmIssue, SwarmOwner, SwarmSnapshot } from "@/types/swarm";

export type SwarmOwnersTabProps = {
  snapshot: SwarmSnapshot;
  selectedOwnerId: string | null;
  onSelectOwner: (ownerId: string | null) => void;
  onOpenIssue: (issueId: string) => void;
  onFilterBoardByOwner: (ownerHandle: string) => void;
  onMessageOwner?: (teamId: string, memberId: string, text: string) => Promise<void>;
  onInterruptOwner?: (teamId: string, memberId: string) => Promise<void>;
};

type OwnerStatusFilter = "all" | "active" | "done" | "failed";

type OwnerFilterPill = {
  id: OwnerStatusFilter;
  label: string;
  count: number;
};

const OWNER_SORT_RANK: Record<SwarmOwner["status"], number> = {
  waiting_for_approval: 1,
  blocked: 2,
  running: 3,
  queued: 4,
  failed: 5,
  idle: 6,
  completed: 7,
  cancelled: 7,
};

function ownerBucket(owner: SwarmOwner): Exclude<OwnerStatusFilter, "all"> {
  if (owner.status === "failed") return "failed";
  if (isOwnerActiveStatus(owner.status)) return "active";
  return "done";
}

function sortOwnersForRoster(owners: SwarmOwner[]): SwarmOwner[] {
  return [...owners].sort((a, b) => {
    const rankA = a.role === "coordinator" ? 0 : OWNER_SORT_RANK[a.status];
    const rankB = b.role === "coordinator" ? 0 : OWNER_SORT_RANK[b.status];
    if (rankA !== rankB) return rankA - rankB;
    const timeDiff = (b.updatedAt || 0) - (a.updatedAt || 0);
    if (timeDiff !== 0) return timeDiff;
    return a.name.localeCompare(b.name);
  });
}

function buildOwnedIssuesMap(owners: SwarmOwner[], issues: SwarmIssue[]): Map<string, SwarmIssue[]> {
  const byOwnerId = new Map<string, SwarmIssue[]>();
  const ownerByHandle = new Map<string, string>();
  for (const owner of owners) {
    byOwnerId.set(owner.id, []);
    ownerByHandle.set(owner.handle.toLowerCase(), owner.id);
  }
  for (const issue of issues) {
    const directList = issue.ownerId ? byOwnerId.get(issue.ownerId) : undefined;
    if (directList) {
      directList.push(issue);
      continue;
    }
    const handleOwnerId = issue.ownerHandle ? ownerByHandle.get(issue.ownerHandle.toLowerCase()) : undefined;
    if (handleOwnerId) {
      byOwnerId.get(handleOwnerId)?.push(issue);
    }
  }
  return byOwnerId;
}

function ownerMatchesQuery(owner: SwarmOwner, ownedIssues: SwarmIssue[], query: string): boolean {
  if (!query) return true;
  const fields = [
    owner.name,
    owner.handle,
    `@${owner.handle}`,
    owner.roleLabel,
    owner.model,
    owner.lane,
    owner.taskName,
    owner.agentPath,
    owner.destination?.label,
    owner.latestActivity,
    owner.errorSummary,
    ...ownedIssues.map((issue) => `${issue.key} ${issue.title}`),
  ];
  return fields.some((field) => field?.toLowerCase().includes(query));
}

function buildFilterPills(owners: SwarmOwner[]): OwnerFilterPill[] {
  let active = 0;
  let done = 0;
  let failed = 0;
  for (const owner of owners) {
    const bucket = ownerBucket(owner);
    if (bucket === "active") active += 1;
    else if (bucket === "failed") failed += 1;
    else done += 1;
  }
  return [
    { id: "all", label: "All", count: owners.length },
    { id: "active", label: "Active", count: active },
    { id: "done", label: "Done", count: done },
    { id: "failed", label: "Failed", count: failed },
  ];
}

export function SwarmOwnersTab({
  snapshot,
  selectedOwnerId,
  onSelectOwner,
  onOpenIssue,
  onFilterBoardByOwner,
  onMessageOwner,
  onInterruptOwner,
}: SwarmOwnersTabProps): React.JSX.Element {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<OwnerStatusFilter>("all");

  if (snapshot.owners.length === 0) {
    return (
      <SwarmEmptyState
        icon={<Users />}
        title="No owners yet"
        description="Coordinators, teammates, and delegated subagents will appear here once work starts."
      />
    );
  }

  const orderedOwners = sortOwnersForRoster(snapshot.owners);
  const ownedIssuesMap = buildOwnedIssuesMap(orderedOwners, snapshot.issues);
  const filterPills = buildFilterPills(orderedOwners);
  const query = search.trim().toLowerCase();

  const filteredOwners = orderedOwners.filter(
    (owner) =>
      (statusFilter === "all" || ownerBucket(owner) === statusFilter) &&
      ownerMatchesQuery(owner, ownedIssuesMap.get(owner.id) ?? [], query),
  );

  const isFiltered = query.length > 0 || statusFilter !== "all";
  const selectedOwner = selectedOwnerId ? (orderedOwners.find((owner) => owner.id === selectedOwnerId) ?? null) : null;
  const selectedHiddenByFilter =
    selectedOwner !== null && !filteredOwners.some((owner) => owner.id === selectedOwner.id);

  const clearFilters = () => {
    setSearch("");
    setStatusFilter("all");
  };

  return (
    <div className="space-y-3">
      <SwarmOwnersFilterBar
        search={search}
        statusFilter={statusFilter}
        filterPills={filterPills}
        onSearchChange={setSearch}
        onStatusFilterChange={setStatusFilter}
      />

      {selectedOwner ? (
        <SwarmFocusedOwnerBanner
          handle={selectedOwner.handle}
          hiddenByFilter={selectedHiddenByFilter}
          onShow={clearFilters}
          onClear={() => onSelectOwner(null)}
        />
      ) : null}

      {filteredOwners.length > 0 ? (
        <ul className="space-y-2.5" aria-label="Swarm owners roster">
          {filteredOwners.map((owner) => (
            <SwarmOwnerCard
              key={owner.id}
              owner={owner}
              ownedIssues={ownedIssuesMap.get(owner.id) ?? []}
              selected={owner.id === selectedOwnerId}
              onSelect={() => onSelectOwner(owner.id === selectedOwnerId ? null : owner.id)}
              onOpenIssue={onOpenIssue}
              onFilterBoardByOwner={onFilterBoardByOwner}
              onMessageOwner={onMessageOwner}
              onInterruptOwner={onInterruptOwner}
            />
          ))}
        </ul>
      ) : (
        <SwarmEmptyState
          icon={<Users />}
          title="No matching owners"
          description="Try clearing the search query or switching the status filter."
          action={
            isFiltered ? (
              <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : undefined
          }
        />
      )}
    </div>
  );
}

function SwarmOwnersFilterBar({
  search,
  statusFilter,
  filterPills,
  onSearchChange,
  onStatusFilterChange,
}: {
  search: string;
  statusFilter: OwnerStatusFilter;
  filterPills: OwnerFilterPill[];
  onSearchChange: (value: string) => void;
  onStatusFilterChange: (value: OwnerStatusFilter) => void;
}): React.JSX.Element {
  return (
    <div className="space-y-2">
      <InputGroup className="h-8 bg-card shadow-none ring-border/70">
        <InputGroupAddon align="inline-start" className="pl-2 pr-0 text-muted-foreground">
          <Search aria-hidden="true" className="size-3.5" />
        </InputGroupAddon>
        <InputGroupInput
          type="search"
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Filter owners, handles, models…"
          aria-label="Filter owners"
          className="pl-1.5 font-normal"
        />
        {search ? (
          <InputGroupAddon align="inline-end">
            <InputGroupButton type="button" aria-label="Clear owner search" onClick={() => onSearchChange("")}>
              <X className="size-3.5" />
            </InputGroupButton>
          </InputGroupAddon>
        ) : null}
      </InputGroup>

      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter owners by status">
        {filterPills.map((pill) => {
          const active = statusFilter === pill.id;
          return (
            <button
              key={pill.id}
              type="button"
              aria-pressed={active}
              onClick={() => onStatusFilterChange(pill.id)}
              className={cn(
                "inline-flex h-6 items-center gap-1.5 rounded-full px-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "bg-accent/75 font-semibold text-foreground ring-1 ring-border/70"
                  : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
              )}
            >
              <span>{pill.label}</span>
              <span className="font-mono text-xs tabular-nums text-muted-foreground">{pill.count}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function SwarmFocusedOwnerBanner({
  handle,
  hiddenByFilter,
  onShow,
  onClear,
}: {
  handle: string;
  hiddenByFilter: boolean;
  onShow: () => void;
  onClear: () => void;
}): React.JSX.Element {
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg bg-muted/35 px-2.5 py-1.5 text-sm ring-1 ring-border/70">
      <span className="min-w-0 truncate text-muted-foreground">
        Focused on <span className="font-mono font-medium text-foreground">@{handle}</span>
      </span>
      <div className="flex shrink-0 items-center gap-1">
        {hiddenByFilter ? (
          <Button type="button" variant="ghost" size="sm" className="h-6 rounded-md px-2 text-sm" onClick={onShow}>
            Show
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-6 rounded-md px-2 text-sm text-muted-foreground hover:text-foreground"
          onClick={onClear}
        >
          Clear
        </Button>
      </div>
    </div>
  );
}
