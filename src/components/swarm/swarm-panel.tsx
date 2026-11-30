import { useState } from "react";
import type * as React from "react";
import { RefreshCw } from "lucide-react";
import { SwarmBoardTab } from "@/components/swarm/swarm-board-tab";
import { SwarmIssuesTab } from "@/components/swarm/swarm-issues-tab";
import { SwarmOverviewTab } from "@/components/swarm/swarm-overview-tab";
import { SwarmOwnersTab } from "@/components/swarm/swarm-owners-tab";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { selectThreadSwarmSnapshot } from "@/lib/swarm-selectors";
import { cn } from "@/lib/utils";
import { useRoderStore } from "@/stores/roder-store";
import type { SubagentLifecycleEvent, SubagentTraceView } from "@/types/roder";
import type { SwarmProgressState, SwarmSnapshot, SwarmTabId } from "@/types/swarm";

export type SwarmPanelProps = {
  threadId: string;
  initialTab?: SwarmTabId;
  snapshotOverride?: SwarmSnapshot;
  threadRunningOverride?: boolean;
};

const EMPTY_TRACES: SubagentTraceView[] = [];
const EMPTY_LIFECYCLE: SubagentLifecycleEvent[] = [];
const EMPTY_PROGRESS: SwarmProgressState[] = [];
const EMPTY_METHODS: string[] = [];

export function SwarmPanel({
  threadId,
  initialTab = "overview",
  snapshotOverride,
  threadRunningOverride,
}: SwarmPanelProps): React.JSX.Element {
  if (snapshotOverride) {
    const hasLiveControls = snapshotOverride.owners.some((owner) => owner.canMessage || owner.canInterrupt);
    return (
      <SwarmPanelContent
        key={threadId}
        snapshot={snapshotOverride}
        threadRunning={Boolean(threadRunningOverride)}
        initialTab={initialTab}
        showRefresh={hasLiveControls}
        onRefresh={
          hasLiveControls
            ? async () => {
                await useRoderStore.getState().hydrateSwarmForThread(threadId);
              }
            : undefined
        }
        onMessageOwner={async (teamId, memberId, text) => {
          await useRoderStore.getState().sendSwarmMemberMessage(teamId, memberId, text);
        }}
        onInterruptOwner={async (teamId, memberId) => {
          await useRoderStore.getState().interruptSwarmMember(teamId, memberId);
        }}
      />
    );
  }

  return <ConnectedSwarmPanel threadId={threadId} initialTab={initialTab} />;
}

function ConnectedSwarmPanel({
  threadId,
  initialTab,
}: {
  threadId: string;
  initialTab: SwarmTabId;
}): React.JSX.Element {
  const thread = useRoderStore(
    (state) => state.threadDetails[threadId] ?? state.threads.find((item) => item.id === threadId),
  );
  const threadDetails = useRoderStore((state) => state.threadDetails);
  const nativeTraces = useRoderStore((state) => state.subagentTracesByThread[threadId] ?? EMPTY_TRACES);
  const lifecycleEvents = useRoderStore((state) => state.subagentLifecycleByThread[threadId] ?? EMPTY_LIFECYCLE);
  const swarmTeamsById = useRoderStore((state) => state.swarmTeamsById);
  const swarmTeamIdsByThread = useRoderStore((state) => state.swarmTeamIdsByThread);
  const swarmMailboxByTeamId = useRoderStore((state) => state.swarmMailboxByTeamId);
  const swarmProgress = useRoderStore((state) => state.swarmProgressByThread[threadId] ?? EMPTY_PROGRESS);
  const appServerMethods = useRoderStore((state) => state.status.appServerMethods);

  const methods = appServerMethods ?? EMPTY_METHODS;
  const supportsTeamHydration = methods.includes("team/list") && methods.includes("team/read");
  const supportsTeamControls = methods.includes("team/member/message") && methods.includes("team/member/interrupt");

  const snapshot = selectThreadSwarmSnapshot({
    threadId,
    thread,
    childThreadsById: threadDetails,
    nativeTraces,
    lifecycleEvents,
    swarmTeamsById,
    swarmTeamIdsByThread,
    swarmMailboxByTeamId,
    swarmProgress,
    supportsTeamControls,
  });

  const threadRunning = thread?.status?.type === "running";

  return (
    <>
      {threadId ? <SwarmThreadHydrator key={threadId} threadId={threadId} /> : null}
      <SwarmPanelContent
        key={threadId}
        snapshot={snapshot}
        threadRunning={threadRunning}
        initialTab={initialTab}
        showRefresh={supportsTeamHydration}
        onRefresh={
          supportsTeamHydration
            ? async () => {
                await useRoderStore.getState().hydrateSwarmForThread(threadId);
              }
            : undefined
        }
        onMessageOwner={async (teamId, memberId, text) => {
          await useRoderStore.getState().sendSwarmMemberMessage(teamId, memberId, text);
        }}
        onInterruptOwner={async (teamId, memberId) => {
          await useRoderStore.getState().interruptSwarmMember(teamId, memberId);
        }}
      />
    </>
  );
}

function SwarmThreadHydrator({ threadId }: { threadId: string }): null {
  useMountEffect(() => {
    void useRoderStore.getState().hydrateSwarmForThread(threadId);
  });
  return null;
}

function SwarmPanelContent({
  snapshot,
  threadRunning = false,
  initialTab,
  showRefresh,
  onRefresh,
  onMessageOwner,
  onInterruptOwner,
}: {
  snapshot: SwarmSnapshot;
  threadRunning?: boolean;
  initialTab: SwarmTabId;
  showRefresh: boolean;
  onRefresh?: () => Promise<void>;
  onMessageOwner?: (teamId: string, memberId: string, text: string) => Promise<void>;
  onInterruptOwner?: (teamId: string, memberId: string) => Promise<void>;
}): React.JSX.Element {
  const [activeTab, setActiveTab] = useState<SwarmTabId>(initialTab);
  const [boardOwnerFilter, setBoardOwnerFilter] = useState<string | null>(null);
  const [issueOwnerFilter, setIssueOwnerFilter] = useState<string | null>(null);
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);
  const [selectedOwnerId, setSelectedOwnerId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const { counts } = snapshot;
  const issueAttentionCount = counts.issuesBlocked + counts.issuesFailed;
  const hasAttention = counts.attentionCount > 0 || issueAttentionCount > 0;
  const title = snapshot.title.trim() || "Swarm";

  const statusBadge = snapshot.isLive
    ? {
        label: "Live",
        dotClass: "bg-emerald-500 animate-pulse",
        textClass: "text-emerald-700 dark:text-emerald-400",
      }
    : threadRunning
      ? {
          label: "Working",
          dotClass: "bg-emerald-500 animate-pulse",
          textClass: "text-emerald-700 dark:text-emerald-400",
        }
      : hasAttention
        ? {
            label: "Attention",
            dotClass: "bg-amber-500",
            textClass: "text-amber-700 dark:text-amber-400",
          }
        : {
            label: "Idle",
            dotClass: "bg-muted-foreground/45",
            textClass: "text-muted-foreground",
          };

  const handleRefresh = async (): Promise<void> => {
    if (!onRefresh || refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const handleShowTab = (nextTab: SwarmTabId): void => {
    if (nextTab === "issues") {
      setSelectedIssueId(null);
    }
    setActiveTab(nextTab);
  };

  const handleInspectOwner = (ownerId: string): void => {
    setSelectedOwnerId(ownerId);
    setActiveTab("owners");
  };

  const handleOpenIssue = (issueId: string): void => {
    setSelectedIssueId(issueId);
    setActiveTab("issues");
  };

  const handleFilterBoardByOwner = (ownerHandle: string): void => {
    setBoardOwnerFilter(ownerHandle);
    setActiveTab("board");
  };

  return (
    <Tabs
      value={activeTab}
      onValueChange={(value) => setActiveTab(value as SwarmTabId)}
      className="flex h-full min-h-0 flex-col gap-0"
    >
      <header className="shrink-0 border-b border-border/60 px-4 pt-3.5">
        <div className="flex min-w-0 items-start justify-between gap-2 pb-2">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[14px] font-semibold tracking-tight text-foreground" title={title}>
              {title}
            </h2>
            {snapshot.subtitle ? (
              <p className="mt-0.5 truncate text-sm font-normal text-muted-foreground" title={snapshot.subtitle}>
                {snapshot.subtitle}
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 px-1.5 py-0.5 text-sm font-medium whitespace-nowrap",
                statusBadge.textClass,
              )}
            >
              <span aria-hidden="true" className={cn("size-1.5 rounded-full", statusBadge.dotClass)} />
              {statusBadge.label}
            </span>
            {showRefresh && onRefresh ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={refreshing}
                aria-label="Refresh swarm"
                title="Refresh swarm"
                className="rounded-md text-muted-foreground hover:text-foreground"
                onClick={() => void handleRefresh()}
              >
                <RefreshCw aria-hidden="true" className={cn("size-3.5", refreshing && "animate-spin")} />
              </Button>
            ) : null}
          </div>
        </div>

        <TabsList variant="line" aria-label="Swarm views" className="h-8 max-w-full gap-3 overflow-x-auto p-0">
          <TabsTrigger value="overview" className="flex-none px-0.5 pb-2 after:bottom-0">
            Overview
          </TabsTrigger>
          <TabsTrigger value="board" className="flex-none px-0.5 pb-2 after:bottom-0">
            <span>Board</span>
            <TabCountBadge count={counts.boardTotal} />
          </TabsTrigger>
          <TabsTrigger value="issues" className="flex-none px-0.5 pb-2 after:bottom-0">
            <span>Issues</span>
            <TabCountBadge
              count={counts.issuesTotal}
              highlight={issueAttentionCount > 0}
              ariaLabel={
                issueAttentionCount > 0
                  ? `${counts.issuesTotal} issues, ${issueAttentionCount} need attention`
                  : undefined
              }
            />
          </TabsTrigger>
          <TabsTrigger value="owners" className="flex-none px-0.5 pb-2 after:bottom-0">
            <span>Owners</span>
            <TabCountBadge count={counts.ownersTotal} />
          </TabsTrigger>
        </TabsList>
      </header>

      <TabsContent value="overview" className="min-h-0 flex-1 overflow-y-auto px-4 py-3.5 pb-6 text-base">
        <SwarmOverviewTab
          snapshot={snapshot}
          onShowTab={handleShowTab}
          onInspectOwner={handleInspectOwner}
          onOpenIssue={handleOpenIssue}
        />
      </TabsContent>

      <TabsContent value="board" className="min-h-0 flex-1 overflow-y-auto px-4 py-3.5 pb-6 text-base">
        <SwarmBoardTab
          snapshot={snapshot}
          ownerFilter={boardOwnerFilter}
          onOwnerFilterChange={setBoardOwnerFilter}
          onInspectOwner={handleInspectOwner}
        />
      </TabsContent>

      <TabsContent value="issues" className="min-h-0 flex-1 overflow-y-auto px-4 py-3.5 pb-6 text-base">
        <SwarmIssuesTab
          snapshot={snapshot}
          ownerFilter={issueOwnerFilter}
          selectedIssueId={selectedIssueId}
          onOwnerFilterChange={setIssueOwnerFilter}
          onSelectIssue={setSelectedIssueId}
          onInspectOwner={handleInspectOwner}
        />
      </TabsContent>

      <TabsContent value="owners" className="min-h-0 flex-1 overflow-y-auto px-4 py-3.5 pb-6 text-base">
        <SwarmOwnersTab
          snapshot={snapshot}
          selectedOwnerId={selectedOwnerId}
          onSelectOwner={setSelectedOwnerId}
          onOpenIssue={handleOpenIssue}
          onFilterBoardByOwner={handleFilterBoardByOwner}
          onMessageOwner={onMessageOwner}
          onInterruptOwner={onInterruptOwner}
        />
      </TabsContent>
    </Tabs>
  );
}

function TabCountBadge({
  count,
  highlight = false,
  ariaLabel,
}: {
  count: number;
  highlight?: boolean;
  ariaLabel?: string;
}): React.JSX.Element {
  return (
    <span
      aria-label={ariaLabel}
      className={cn(
        "inline-flex items-center justify-center font-mono text-xs font-medium tabular-nums",
        highlight
          ? "rounded-full bg-amber-500/15 px-1.5 py-0.5 text-amber-700 ring-1 ring-amber-500/35 dark:text-amber-400"
          : "text-muted-foreground",
      )}
    >
      {count}
    </span>
  );
}
