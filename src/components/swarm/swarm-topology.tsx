import type * as React from "react";
import { Users } from "lucide-react";
import {
  formatSwarmDuration,
  isOwnerActiveStatus,
  ownerAccent,
  ownerStatusLabel,
} from "@/components/swarm/swarm-ui-format";
import { SwarmOwnerBadge, SwarmStatusDot } from "@/components/swarm/swarm-ui-shared";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { SwarmOwner } from "@/types/swarm";

type TopologyTree = {
  roots: SwarmOwner[];
  childrenByParentId: Map<string, SwarmOwner[]>;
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

const DOT_GRID_STYLE: React.CSSProperties = {
  backgroundImage:
    "radial-gradient(circle, color-mix(in oklab, var(--color-border) 75%, transparent) 1px, transparent 1px)",
  backgroundSize: "14px 14px",
};

function compareOwners(a: SwarmOwner, b: SwarmOwner): number {
  const rankA = a.role === "coordinator" ? 0 : OWNER_SORT_RANK[a.status];
  const rankB = b.role === "coordinator" ? 0 : OWNER_SORT_RANK[b.status];
  if (rankA !== rankB) return rankA - rankB;
  const timeDiff = (b.updatedAt || 0) - (a.updatedAt || 0);
  if (timeDiff !== 0) return timeDiff;
  return a.name.localeCompare(b.name);
}

function resolveParentOwnerId(
  owner: SwarmOwner,
  byId: Map<string, SwarmOwner>,
  primaryCoordinator: SwarmOwner | null,
): string | null {
  if (owner.parentOwnerId && owner.parentOwnerId !== owner.id && byId.has(owner.parentOwnerId)) {
    return owner.parentOwnerId;
  }
  if (owner.role !== "coordinator" && primaryCoordinator && primaryCoordinator.id !== owner.id) {
    return primaryCoordinator.id;
  }
  return null;
}

function appendUnreachableCycleRoots(
  owners: SwarmOwner[],
  roots: SwarmOwner[],
  childrenByParentId: Map<string, SwarmOwner[]>,
): void {
  const reachable = new Set<string>();
  const stack = [...roots];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || reachable.has(current.id)) continue;
    reachable.add(current.id);
    for (const child of childrenByParentId.get(current.id) ?? []) {
      stack.push(child);
    }
  }
  for (const owner of owners) {
    if (!reachable.has(owner.id)) {
      roots.push(owner);
    }
  }
}

function buildTopologyTree(owners: SwarmOwner[]): TopologyTree {
  const byId = new Map(owners.map((owner) => [owner.id, owner]));
  const coordinators = owners.filter((owner) => owner.role === "coordinator").sort(compareOwners);
  const primaryCoordinator = coordinators[0] ?? null;

  const roots: SwarmOwner[] = [];
  const childrenByParentId = new Map<string, SwarmOwner[]>();

  for (const owner of owners) {
    const parentId = resolveParentOwnerId(owner, byId, primaryCoordinator);
    if (parentId) {
      const siblings = childrenByParentId.get(parentId);
      if (siblings) {
        siblings.push(owner);
      } else {
        childrenByParentId.set(parentId, [owner]);
      }
    } else {
      roots.push(owner);
    }
  }

  roots.sort(compareOwners);
  for (const siblings of childrenByParentId.values()) {
    siblings.sort(compareOwners);
  }

  appendUnreachableCycleRoots(owners, roots, childrenByParentId);
  return { roots, childrenByParentId };
}

function topologyCounterLabel(owner: SwarmOwner, childCount: number): string | null {
  if (owner.issueCount > 0) {
    const countText =
      owner.activeIssueCount > 0 ? `${owner.activeIssueCount}/${owner.issueCount}` : String(owner.issueCount);
    return `${countText} ${owner.issueCount === 1 ? "issue" : "issues"}`;
  }
  if (owner.role === "coordinator" && childCount > 0) {
    return `${childCount} ${childCount === 1 ? "worker" : "workers"}`;
  }
  return null;
}

export function SwarmTopologySection({
  owners,
  onInspectOwner,
  onShowAllOwners,
}: {
  owners: SwarmOwner[];
  onInspectOwner: (ownerId: string) => void;
  onShowAllOwners: () => void;
}): React.JSX.Element {
  const topology = buildTopologyTree(owners);
  const singleRoot = topology.roots.length === 1 ? topology.roots[0]! : null;
  const directWorkers = singleRoot ? (topology.childrenByParentId.get(singleRoot.id) ?? []) : [];
  const useFlowDiagram = Boolean(singleRoot && directWorkers.length >= 1 && directWorkers.length <= 8);

  return (
    <section aria-label="Swarm topology" className="space-y-2">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <h3 className="flex items-center gap-1.5 text-base font-semibold text-foreground">
          <Users aria-hidden="true" className="size-3.5 text-muted-foreground" />
          Topology
          <span className="font-mono text-sm font-medium text-muted-foreground">{owners.length}</span>
        </h3>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 rounded-md px-2 text-sm text-muted-foreground hover:text-foreground"
          onClick={onShowAllOwners}
        >
          All owners
        </Button>
      </div>

      {owners.length === 0 ? (
        <p className="rounded-xl bg-muted/30 px-3 py-2.5 text-sm font-normal text-muted-foreground">
          No owners recorded for this thread yet.
        </p>
      ) : useFlowDiagram && singleRoot ? (
        <TopologyFlowCanvas
          coordinator={singleRoot}
          workers={directWorkers}
          childrenByParentId={topology.childrenByParentId}
          onInspectOwner={onInspectOwner}
        />
      ) : (
        <div style={DOT_GRID_STYLE} className="rounded-xl bg-muted/20 p-3 ring-1 ring-border/60 dark:bg-card/40">
          <ul className="space-y-2">
            {topology.roots.map((root) => (
              <TopologyBranch
                key={root.id}
                owner={root}
                childrenByParentId={topology.childrenByParentId}
                onInspectOwner={onInspectOwner}
                visited={new Set()}
                depth={0}
              />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function TopologyFlowCanvas({
  coordinator,
  workers,
  childrenByParentId,
  onInspectOwner,
}: {
  coordinator: SwarmOwner;
  workers: SwarmOwner[];
  childrenByParentId: Map<string, SwarmOwner[]>;
  onInspectOwner: (ownerId: string) => void;
}): React.JSX.Element {
  const count = workers.length;

  return (
    <div style={DOT_GRID_STYLE} className="@container rounded-xl bg-muted/20 p-3 ring-1 ring-border/60 dark:bg-card/40">
      <div className="flex flex-col gap-2 @[460px]:grid @[460px]:grid-cols-[minmax(0,0.82fr)_32px_minmax(0,1.18fr)] @[460px]:items-stretch @[460px]:gap-0">
        <div className="flex items-center">
          <div className="relative w-full min-w-0">
            <TopologyFlowNode owner={coordinator} childCount={count} onInspectOwner={onInspectOwner} pinSide="right" />
          </div>
        </div>

        <svg
          aria-hidden="true"
          viewBox="0 0 32 100"
          preserveAspectRatio="none"
          className="hidden h-full w-full overflow-visible @[460px]:block"
        >
          {workers.map((worker, index) => {
            const targetY = count === 1 ? 50 : ((index + 0.5) / count) * 100;
            const accent = ownerAccent(worker.handle, worker.role);
            const isActive = isOwnerActiveStatus(worker.status);
            return (
              <path
                key={`edge:${worker.id}`}
                d={`M 0,50 C 16,50 16,${targetY.toFixed(2)} 32,${targetY.toFixed(2)}`}
                fill="none"
                vectorEffect="non-scaling-stroke"
                strokeWidth={isActive ? 1.75 : 1.25}
                strokeDasharray={isActive ? undefined : "3 3"}
                className={isActive ? accent.strokeClass : "stroke-border"}
              />
            );
          })}
        </svg>

        <ul
          className="ml-3.5 flex flex-col justify-center gap-2 border-l border-border/70 pl-3 @[460px]:ml-0 @[460px]:border-l-0 @[460px]:pl-0"
          aria-label={`Workers under ${coordinator.name}`}
        >
          {workers.map((worker) => {
            const nested = childrenByParentId.get(worker.id) ?? [];
            return (
              <li key={worker.id} className="min-w-0 space-y-1.5">
                <TopologyFlowNode
                  owner={worker}
                  childCount={nested.length}
                  onInspectOwner={onInspectOwner}
                  pinSide="left"
                />
                {nested.length > 0 ? (
                  <ul
                    className="ml-3 space-y-1 border-l border-border/70 pl-2.5"
                    aria-label={`Workers under ${worker.name}`}
                  >
                    {nested.map((sub) => (
                      <li key={sub.id} className="min-w-0">
                        <TopologyFlowNode
                          owner={sub}
                          childCount={(childrenByParentId.get(sub.id) ?? []).length}
                          onInspectOwner={onInspectOwner}
                        />
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

function TopologyFlowNode({
  owner,
  childCount,
  onInspectOwner,
  pinSide,
}: {
  owner: SwarmOwner;
  childCount: number;
  onInspectOwner: (ownerId: string) => void;
  pinSide?: "left" | "right";
}): React.JSX.Element {
  const duration = formatSwarmDuration(owner.elapsedMs);
  const counterLabel = topologyCounterLabel(owner, childCount);
  const active = isOwnerActiveStatus(owner.status);
  const accent = ownerAccent(owner.handle, owner.role);
  const metaLine = [owner.model, duration].filter(Boolean).join(" · ") || owner.roleLabel;

  return (
    <button
      type="button"
      onClick={() => onInspectOwner(owner.id)}
      className={cn(
        "relative flex w-full min-w-0 items-center gap-2 rounded-xl bg-card px-2.5 py-2 text-left ring-1 outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring",
        owner.role === "coordinator" ? "ring-border/90" : "ring-border/65",
      )}
    >
      {pinSide === "left" ? (
        <span
          aria-hidden="true"
          className={cn(
            "absolute -left-1 top-1/2 hidden size-1.5 -translate-y-1/2 rounded-full ring-2 ring-background @[460px]:block",
            active ? accent.dotClass : "bg-border",
          )}
        />
      ) : null}
      {pinSide === "right" ? (
        <span
          aria-hidden="true"
          className="absolute -right-1 top-1/2 hidden size-1.5 -translate-y-1/2 rounded-full bg-foreground/45 ring-2 ring-background @[460px]:block"
        />
      ) : null}

      <SwarmOwnerBadge
        handle={owner.handle}
        name={owner.name}
        role={owner.role}
        status={owner.status}
        size={owner.role === "coordinator" ? "md" : "sm"}
      />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-base font-medium text-foreground">{owner.name}</span>
        </div>
        <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
          @{owner.handle}
          {metaLine ? ` · ${metaLine}` : ""}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-0.5">
        <span
          className={cn(
            "inline-flex items-center gap-1 text-xs font-medium",
            active ? "text-foreground" : "text-muted-foreground",
          )}
        >
          <SwarmStatusDot status={owner.status} />
          {ownerStatusLabel(owner.status)}
        </span>
        {counterLabel ? (
          <span className="font-mono text-xs tabular-nums text-muted-foreground">{counterLabel}</span>
        ) : null}
      </div>
    </button>
  );
}

function TopologyBranch({
  owner,
  childrenByParentId,
  onInspectOwner,
  visited,
  depth,
  connector,
}: {
  owner: SwarmOwner;
  childrenByParentId: Map<string, SwarmOwner[]>;
  onInspectOwner: (ownerId: string) => void;
  visited: Set<string>;
  depth: number;
  connector?: "middle" | "last";
}): React.JSX.Element | null {
  if (visited.has(owner.id) || depth > 8) {
    return null;
  }
  const nextVisited = new Set(visited);
  nextVisited.add(owner.id);
  const children = (childrenByParentId.get(owner.id) ?? []).filter((child) => !nextVisited.has(child.id));

  return (
    <li className={cn("min-w-0", connector && "relative pl-4", connector === "middle" && "pb-1.5")}>
      {connector ? (
        <>
          <span
            aria-hidden="true"
            className={cn("absolute left-0 top-0 w-px bg-border/90", connector === "last" ? "h-5" : "bottom-0")}
          />
          <span aria-hidden="true" className="absolute left-0 top-5 h-px w-3.5 bg-border/90" />
        </>
      ) : null}

      <TopologyFlowNode owner={owner} childCount={children.length} onInspectOwner={onInspectOwner} />

      {children.length > 0 ? (
        <ul className="ml-4 pt-1.5" aria-label={`Workers under ${owner.name}`}>
          {children.map((child, index) => (
            <TopologyBranch
              key={child.id}
              owner={child}
              childrenByParentId={childrenByParentId}
              onInspectOwner={onInspectOwner}
              visited={nextVisited}
              depth={depth + 1}
              connector={index === children.length - 1 ? "last" : "middle"}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}
