import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronRight,
  CirclePlus,
  Cloud,
  Pencil,
  Plus,
  Search,
  Settings,
  Store,
  ListTodo,
  MessagesSquare,
  Computer,
  X,
} from "lucide-react";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { RoderAgentAvatar } from "@/components/roder-agent-avatar";
import { SidebarUpdateButton } from "@/components/sidebar-update-button";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useIssuesStore } from "@/lib/issues-ipc";
import { roderNeedsYouCount } from "@/lib/roder-board";
import { roderAgentsIpc } from "@/lib/roder-agents-ipc";
import { roderIpc } from "@/lib/roder-ipc";
import type { RoderAgent } from "@/types/roder-agents";
import { Link } from "@tanstack/react-router";
import { useId, useReducer, useRef, useState } from "react";
import { useCloudMachinesStore } from "@/stores/cloud-machines-store";
import { useRoderStore } from "@/stores/roder-store";
import type { RoderThread, SubagentTraceView } from "@/types/roder";
import { DotMatrixSpinner } from "@/components/ui/dot-matrix-spinner";
import { Kbd } from "@/components/ui/kbd";
import { currentPlatform, shortcutLabel } from "@/lib/platform-shortcuts";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { isThreadRunning } from "@/lib/roder-thread";
import { cn } from "@/lib/utils";
import { groupThreadsByFolder, moveSidebarProject, sidebarProjectOrder } from "@/lib/sidebar-thread-groups";
import { visibleThreadsForGroup } from "@/lib/sidebar-thread-visibility";
import { readArchivedSidebarProjects, setSidebarProjectArchived } from "@/lib/sidebar-project-archive";
import { readSidebarThreadNames, renameSidebarThread } from "@/lib/sidebar-thread-names";
import { roderWorkerProjectPaths } from "@/lib/roder-thread-titles";
import { threadNotificationDot, type ThreadNotificationDot } from "@/lib/sidebar-thread-indicators";

export function filterRoderAgents<T extends Pick<RoderAgent, "name" | "mission" | "workspaceId">>(
  agents: T[],
  query: string,
  workspaces: { id: string; name: string }[],
): T[] {
  const search = query.trim().toLowerCase();
  const workspaceNames = new Map(workspaces.map((workspace) => [workspace.id, workspace.name]));
  return agents.filter((agent) =>
    `${agent.name}\n${agent.mission}\n${workspaceNames.get(agent.workspaceId) ?? agent.workspaceId}`
      .toLowerCase()
      .includes(search),
  );
}

export function ordinarySidebarThreads<
  T extends { id: string; parentThreadId?: string | null; workspaceFork?: unknown },
>(
  threads: T[],
  agents: { threadId: string }[],
  tracesByThread: Record<string, readonly Pick<SubagentTraceView, "childThreadId">[]> = {},
): T[] {
  const persistentThreadIds = new Set(agents.map((agent) => agent.threadId));
  const childThreadIds = new Set(
    Object.values(tracesByThread).flatMap((traces) => traces.map((trace) => trace.childThreadId).filter(Boolean)),
  );
  return threads.filter(
    (thread) => !persistentThreadIds.has(thread.id) && !thread.parentThreadId && !childThreadIds.has(thread.id),
  );
}

type SidebarSearchState = { open: boolean; query: string };
export function sidebarSearchReducer(
  state: SidebarSearchState,
  action: { type: "open" } | { type: "close" } | { type: "query"; query: string },
): SidebarSearchState {
  if (action.type === "close") return { open: false, query: "" };
  if (action.type === "open") return { open: true, query: "" };
  return state.open ? { open: true, query: action.query } : state;
}

export function SidebarSearchField({
  search,
  label,
  onChange,
  onClose,
}: {
  search: SidebarSearchState;
  label: string;
  onChange: (query: string) => void;
  onClose: () => void;
}): React.JSX.Element | null {
  if (!search.open) return null;
  return (
    <div className="relative">
      <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-2 size-4 text-sidebar-muted" />
      <input
        ref={(node) => {
          node?.focus();
        }}
        aria-label={label}
        placeholder={label + "…"}
        value={search.query}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
        className="h-8 w-full rounded-lg border border-border bg-background pl-8 pr-8 text-base outline-none placeholder:text-sidebar-muted focus-visible:ring-2 focus-visible:ring-ring"
      />
      <button
        type="button"
        aria-label="Close search"
        onClick={onClose}
        className="absolute right-1 top-1 flex size-6 items-center justify-center rounded-md text-sidebar-muted hover:bg-sidebar-active/25 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

type AppSidebarProps = {
  roderAgentsState: ReturnType<typeof useSidebarRoderAgents>;
  threads: RoderThread[];
  activeThreadId: string;
  activeView: "chat" | "plugins" | "threads" | "issues" | "computers" | "roders";
  hasMoreThreads: boolean;
  loadingMoreThreads: boolean;
  reserveTitlebarSpace: boolean;
  onSelectThread: (threadId: string, kind?: "roder") => void;
  onArchiveThread: (threadId: string) => void;
  onLoadMoreThreads: () => void;
  onNewProject: () => void;
  onNewThread: () => void;
  onNewThreadInFolder: (path: string, cloudMachineId?: string) => void;
  onOpenPlugins: () => void;
  onOpenSettings: () => void;
};

export function AppSidebar({
  roderAgentsState,
  threads,
  activeThreadId,
  activeView,
  hasMoreThreads,
  loadingMoreThreads,
  reserveTitlebarSpace,
  onSelectThread,
  onArchiveThread,
  onLoadMoreThreads,
  onNewProject,
  onNewThread,
  onNewThreadInFolder,
  onOpenPlugins,
  onOpenSettings,
}: AppSidebarProps): React.JSX.Element {
  const [expandedGroupKeys, setExpandedGroupKeys] = useState<Set<string>>(() => new Set());
  const [archivedProjectKeys, setArchivedProjectKeys] = useState(readArchivedSidebarProjects);
  const [threadNames, setThreadNames] = useState(readSidebarThreadNames);
  const [showArchivedProjects, setShowArchivedProjects] = useState(false);
  const [threadSearch, dispatchThreadSearch] = useReducer(sidebarSearchReducer, { open: false, query: "" });
  const {
    roderAgents,
    error: roderAgentsError,
    loading: roderAgentsLoading,
    refresh: refreshRoderAgents,
  } = roderAgentsState;
  const subagentTracesByThread = useRoderStore((state) => state.subagentTracesByThread);
  const pendingWaitRequestsByThread = useRoderStore((state) => state.pendingWaitRequestsByThread);
  const unreadFinishedThreads = useRoderStore((state) => state.unreadFinishedThreads);
  const cloudMachines = useCloudMachinesStore((state) => state.machines);
  const workspaces = useRoderStore((state) => state.workspaces);
  const threadsById = new Map(threads.map((thread) => [thread.id, thread]));
  const indicatorForThread = (thread: RoderThread | undefined): ThreadNotificationDot =>
    threadNotificationDot({
      thread,
      pendingWaitRequestsByThread,
      subagentTracesByThread,
      unreadFinishedThreads,
    });
  const ordinaryThreads = ordinarySidebarThreads(threads, roderAgents, subagentTracesByThread);
  // A Roder's workers run in worktrees of their own; list them under the Roder's project.
  const projectPaths = roderWorkerProjectPaths(ordinaryThreads, workspaces);
  const matchingThreads = ordinaryThreads.filter((thread) =>
    `${threadNames.get(thread.id) ?? thread.name ?? ""}\n${thread.preview}\n${thread.cwd}\n${thread.runner?.providerId ?? ""}\n${thread.runner?.workspace ?? ""}`
      .toLowerCase()
      .includes(threadSearch.query.trim().toLowerCase()),
  );
  const [manualProjectOrder, setManualProjectOrder] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const saved: unknown = JSON.parse(window.localStorage.getItem("sidebar-project-order") ?? "[]");
      return Array.isArray(saved) && saved.every((key) => typeof key === "string") ? saved : [];
    } catch {
      return [];
    }
  });
  const projectOrder = sidebarProjectOrder(ordinaryThreads, manualProjectOrder, projectPaths);
  const archivedProjects = new Set(archivedProjectKeys);
  const threadGroups = groupThreadsByFolder(matchingThreads, projectOrder, cloudMachines, projectPaths).filter(
    (group) => archivedProjects.has(group.key) === showArchivedProjects,
  );

  function handleProjectArchive(key: string, archived: boolean): void {
    setArchivedProjectKeys(setSidebarProjectArchived(archivedProjectKeys, key, archived));
  }

  function handleThreadRename(threadId: string, name: string): void {
    setThreadNames(renameSidebarThread(threadNames, threadId, name));
  }

  function handleProjectDrop(event: React.DragEvent<HTMLElement>, target: string): void {
    event.preventDefault();
    const source = event.dataTransfer.getData("application/x-roder-sidebar-project");
    const next = moveSidebarProject(projectOrder, source, target);
    if (next === projectOrder) return;
    setManualProjectOrder(next);
    try {
      window.localStorage.setItem("sidebar-project-order", JSON.stringify(next));
    } catch {
      // The in-memory order still works if storage is unavailable.
    }
  }

  function handleThreadListScroll(event: React.UIEvent<HTMLDivElement>): void {
    if (!hasMoreThreads || loadingMoreThreads) {
      return;
    }
    const target = event.currentTarget;
    if (target.scrollTop + target.clientHeight >= target.scrollHeight - 240) {
      onLoadMoreThreads();
    }
  }

  function showMoreForGroup(groupKey: string): void {
    setExpandedGroupKeys((current) => {
      const next = new Set(current);
      next.add(groupKey);
      return next;
    });
  }

  function showLessForGroup(groupKey: string): void {
    setExpandedGroupKeys((current) => {
      const next = new Set(current);
      next.delete(groupKey);
      return next;
    });
  }

  return (
    <aside
      className={cn(
        "relative z-20 flex w-full shrink-0 flex-col overflow-visible border-r border-border bg-sidebar text-sidebar-foreground",
        reserveTitlebarSpace && "drag-region",
        reserveTitlebarSpace ? "h-screen" : "h-full",
      )}
    >
      {reserveTitlebarSpace && <div className="h-(--desktop-header-height)" />}
      <div className="no-drag flex flex-col gap-0.5 px-2">
        <SidebarRowButton onClick={onNewThread}>
          <CirclePlus className="size-4" />
          <span className="min-w-0 flex-1 truncate">New Agent</span>
          <Kbd className="ml-auto">{shortcutLabel(currentPlatform(), "N")}</Kbd>
        </SidebarRowButton>
        <SidebarRowButton
          className={cn(activeView === "plugins" && "bg-sidebar-active/20 text-sidebar-active-foreground")}
          onClick={onOpenPlugins}
        >
          <Store className="size-4" />
          <span className="min-w-0 flex-1 truncate">Plugins</span>
        </SidebarRowButton>
        {(
          [
            { view: "threads", to: "/threads", label: "Threads", Icon: MessagesSquare },
            { view: "issues", to: "/issues", label: "Issues", Icon: ListTodo },
            { view: "computers", to: "/computers", label: "Computers", Icon: Computer },
          ] as const
        ).map(({ view, to, label, Icon }) => (
          <Link
            key={view}
            to={to}
            search={true}
            aria-current={activeView === view ? "page" : undefined}
            className={cn(
              "flex h-8 items-center gap-2 rounded-xl px-2 text-base font-medium hover:bg-sidebar-active/20 focus-visible:ring-2 focus-visible:ring-ring",
              activeView === view && "bg-sidebar-active/20 text-sidebar-active-foreground",
            )}
          >
            <Icon className="size-4" />
            <span>{label}</span>
          </Link>
        ))}
      </div>

      <ScrollArea
        className="no-drag mt-3 min-h-0 w-full flex-1"
        viewportClassName="overflow-x-hidden px-2 pb-3"
        onViewportScroll={handleThreadListScroll}
      >
        <div className="flex flex-col gap-4">
          <RoderAgentLinks
            roderAgents={roderAgents}
            threadsById={threadsById}
            indicatorForThread={indicatorForThread}
            error={roderAgentsError}
            loading={roderAgentsLoading}
            onRetry={() => void refreshRoderAgents()}
            activeThreadId={activeView === "chat" ? activeThreadId : ""}
            activeManagement={activeView === "roders"}
            onSelectThread={onSelectThread}
          />
          <section aria-label="Projects" className="space-y-1">
            <div className="flex h-7 items-center gap-2 px-2.5 text-sidebar-heading">
              <h2 className="min-w-0 flex-1 text-base font-medium">
                {showArchivedProjects ? "Archived projects" : "Projects"}
              </h2>
              <button
                type="button"
                aria-label={showArchivedProjects ? "Show active projects" : "Show archived projects"}
                title={showArchivedProjects ? "Show active projects" : "Show archived projects"}
                aria-pressed={showArchivedProjects}
                className="flex size-6 items-center justify-center rounded-md hover:bg-sidebar-active/25 focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setShowArchivedProjects(!showArchivedProjects)}
              >
                <Archive className="size-4" />
              </button>
              <button
                type="button"
                aria-label={threadSearch.open ? "Close project search" : "Search projects"}
                aria-expanded={threadSearch.open}
                className="flex size-6 items-center justify-center rounded-md hover:bg-sidebar-active/25 focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => dispatchThreadSearch({ type: threadSearch.open ? "close" : "open" })}
              >
                <Search className="size-4" />
              </button>
              <button
                type="button"
                aria-label="Add project"
                title="Add project"
                className="flex size-6 items-center justify-center rounded-md hover:bg-sidebar-active/25 focus-visible:ring-2 focus-visible:ring-ring"
                onClick={onNewProject}
              >
                <Plus className="size-4" />
              </button>
            </div>
            <SidebarSearchField
              search={threadSearch}
              label="Search projects"
              onChange={(query) => dispatchThreadSearch({ type: "query", query })}
              onClose={() => dispatchThreadSearch({ type: "close" })}
            />
            {threadGroups.length > 0 ? (
              threadGroups.map((group) => {
                const expanded = expandedGroupKeys.has(group.key);
                const visibility = visibleThreadsForGroup(group.threads, expanded);
                return (
                  <section key={group.key}>
                    <div
                      className="group squircle-corners relative flex h-7 cursor-grab items-center rounded-xl text-base text-sidebar-heading outline-none hover:bg-sidebar-active/20 active:cursor-grabbing"
                      draggable
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData("application/x-roder-sidebar-project", group.key);
                      }}
                      onDragOver={(event) => {
                        if (event.dataTransfer.types.includes("application/x-roder-sidebar-project")) {
                          event.preventDefault();
                          event.dataTransfer.dropEffect = "move";
                        }
                      }}
                      onDrop={(event) => handleProjectDrop(event, group.key)}
                    >
                      {showArchivedProjects ? (
                        <span
                          className="flex min-w-0 flex-1 items-center gap-1.5 truncate px-2.5 pr-8"
                          title={
                            group.remote
                              ? `${group.remote.providerId} · ${group.remote.targetName}:${group.remote.workspace}`
                              : group.path || group.title
                          }
                        >
                          {group.remote && (
                            <Cloud className="size-3.5 shrink-0 text-sidebar-muted" aria-hidden="true" />
                          )}
                          <span className="min-w-0 flex-1 truncate">{group.title}</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-xl px-2.5 pr-14 text-left outline-none focus-visible:bg-sidebar-active/25 focus-visible:text-sidebar-foreground"
                          title={
                            group.remote
                              ? `${group.remote.providerId} · ${group.remote.targetName}:${group.remote.workspace}`
                              : group.path || group.title
                          }
                          aria-label={`New agent in ${group.title}`}
                          onClick={() =>
                            onNewThreadInFolder(group.path, group.remote ? (group.remote.machineId ?? "") : "")
                          }
                        >
                          {group.remote && (
                            <Cloud className="size-3.5 shrink-0 text-sidebar-muted" aria-hidden="true" />
                          )}
                          <span className="min-w-0 flex-1 truncate">{group.title}</span>
                        </button>
                      )}
                      <Tooltip>
                        <TooltipTrigger
                          type="button"
                          className={cn(
                            "absolute flex size-6 items-center justify-center rounded-md text-sidebar-muted opacity-0 outline-none transition-opacity hover:bg-sidebar-active/25 hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100 group-focus-within:opacity-100",
                            showArchivedProjects ? "right-1" : "right-7",
                          )}
                          aria-label={`${showArchivedProjects ? "Restore" : "Archive"} project ${group.title}`}
                          onClick={() => handleProjectArchive(group.key, !showArchivedProjects)}
                        >
                          {showArchivedProjects ? (
                            <ArchiveRestore className="size-3.5" />
                          ) : (
                            <Archive className="size-3.5" />
                          )}
                        </TooltipTrigger>
                        <TooltipContent side="right">
                          {showArchivedProjects ? "Restore project" : "Archive project (keeps conversations)"}
                        </TooltipContent>
                      </Tooltip>
                      {!showArchivedProjects && (
                        <Tooltip>
                          <TooltipTrigger
                            type="button"
                            className="absolute right-1 flex size-6 items-center justify-center rounded-md text-sidebar-muted opacity-0 outline-none transition-opacity hover:bg-sidebar-active/25 hover:text-sidebar-foreground focus-visible:bg-sidebar-active/25 focus-visible:text-sidebar-foreground group-hover:opacity-100 group-focus-within:opacity-100"
                            aria-label={`New agent in ${group.title}`}
                            onClick={() =>
                              onNewThreadInFolder(group.path, group.remote ? (group.remote.machineId ?? "") : "")
                            }
                          >
                            <CirclePlus className="size-3.5" />
                          </TooltipTrigger>
                          <TooltipContent side="right">New agent</TooltipContent>
                        </Tooltip>
                      )}
                    </div>
                    <div className="mt-1 flex flex-col gap-0.5">
                      {visibility.primaryThreads.map((thread) => (
                        <ThreadRow
                          key={thread.id}
                          thread={thread}
                          name={threadNames.get(thread.id)}
                          active={activeView === "chat" && thread.id === activeThreadId}
                          running={isThreadRunning(thread)}
                          indicator={indicatorForThread(thread)}
                          onSelectThread={onSelectThread}
                          onRenameThread={handleThreadRename}
                          onArchiveThread={onArchiveThread}
                        />
                      ))}
                      {visibility.canShowMore && (
                        <SidebarRowButton
                          className="text-base text-sidebar-muted hover:text-sidebar-foreground"
                          onClick={() => showMoreForGroup(group.key)}
                        >
                          <span className="min-w-0 flex-1 truncate">Show more</span>
                          <span className="shrink-0 text-base">+{visibility.hiddenCount}</span>
                        </SidebarRowButton>
                      )}
                      {visibility.overflowThreads.length > 0 && (
                        <div
                          className="thread-overflow-region"
                          data-expanded={expanded ? "true" : undefined}
                          aria-hidden={!expanded}
                        >
                          <div className="thread-overflow-region-inner flex flex-col gap-0.5">
                            {visibility.overflowThreads.map((thread) => (
                              <ThreadRow
                                key={thread.id}
                                thread={thread}
                                name={threadNames.get(thread.id)}
                                active={activeView === "chat" && thread.id === activeThreadId}
                                running={isThreadRunning(thread)}
                                indicator={indicatorForThread(thread)}
                                onSelectThread={onSelectThread}
                                onRenameThread={handleThreadRename}
                                onArchiveThread={onArchiveThread}
                                disabled={!expanded}
                              />
                            ))}
                            {visibility.canShowLess && (
                              <SidebarRowButton
                                className="text-base text-sidebar-muted hover:text-sidebar-foreground"
                                onClick={() => showLessForGroup(group.key)}
                              >
                                <span className="min-w-0 flex-1 truncate">Show less</span>
                              </SidebarRowButton>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </section>
                );
              })
            ) : (
              <div className="px-3 py-2 text-sm text-sidebar-muted">
                {threadSearch.query.trim()
                  ? "No matching threads"
                  : showArchivedProjects
                    ? "No archived projects"
                    : "No threads yet"}
              </div>
            )}
            {hasMoreThreads || loadingMoreThreads ? (
              <SidebarRowButton
                className="text-base text-sidebar-muted hover:text-sidebar-foreground"
                disabled={loadingMoreThreads}
                onClick={onLoadMoreThreads}
              >
                <span className="min-w-0 flex-1 truncate">
                  {loadingMoreThreads ? "Loading sessions..." : "Load more"}
                </span>
              </SidebarRowButton>
            ) : null}
          </section>
        </div>
      </ScrollArea>
      <div className="no-drag flex shrink-0 items-center gap-2 px-2 pb-2">
        <SidebarRowButton
          className="min-w-0 flex-1 focus-visible:ring-2 focus-visible:ring-ring"
          onClick={onOpenSettings}
        >
          <Settings className="size-4" />
          <span>Settings</span>
        </SidebarRowButton>
        <SidebarUpdateButton />
      </div>
    </aside>
  );
}

function ThreadRow({
  thread,
  name,
  active,
  running,
  indicator,
  onSelectThread,
  onRenameThread,
  onArchiveThread,
  disabled = false,
}: {
  thread: RoderThread;
  name?: string;
  active: boolean;
  running: boolean;
  indicator: ThreadNotificationDot;
  onSelectThread: (threadId: string) => void;
  onRenameThread: (threadId: string, name: string) => void;
  onArchiveThread: (threadId: string) => void;
  disabled?: boolean;
}): React.JSX.Element {
  const label = name ?? (thread.name || thread.preview || "Untitled agent");
  const [renaming, setRenaming] = useState(false);
  const renameRequested = useRef(false);
  const rowButton = useRef<HTMLButtonElement>(null);
  const archive = () => onArchiveThread(thread.id);
  const showStatusVisual = indicator !== null || running;
  const statusLabel =
    indicator === "attention"
      ? "Needs approval or answer"
      : running
        ? "Turn running"
        : indicator === "finished"
          ? "Finished, unread"
          : undefined;

  return (
    <>
      <ContextMenu
        disabled={disabled}
        onOpenChangeComplete={(open) => {
          if (!open && renameRequested.current) {
            renameRequested.current = false;
            setRenaming(true);
          }
        }}
      >
        <ContextMenuTrigger
          className={cn(
            "thread-row squircle-corners relative flex h-8 w-full items-center rounded-xl text-left text-base font-medium text-sidebar-foreground outline-none hover:bg-sidebar-active/20",
            active && "bg-sidebar-active/20 text-sidebar-active-foreground",
            disabled && "pointer-events-none opacity-50",
          )}
        >
          <button
            ref={rowButton}
            type="button"
            className="flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2.5 pr-12 text-left outline-none"
            disabled={disabled}
            onClick={() => onSelectThread(thread.id)}
          >
            <span className="min-w-0 flex-1 truncate">{label}</span>
            <span
              className={cn(
                "thread-row-age absolute right-2.5 text-sm text-sidebar-muted",
                showStatusVisual && "flex h-6 w-6 -translate-x-px items-center justify-end",
              )}
              aria-label={statusLabel}
              title={indicator !== null ? statusLabel : undefined}
            >
              {indicator === "attention" ? (
                <span
                  aria-hidden="true"
                  data-thread-dot="attention"
                  className="size-2 rounded-full bg-orange-500 ring-2 ring-orange-500/25"
                />
              ) : running ? (
                <DotMatrixSpinner />
              ) : indicator === "finished" ? (
                <span
                  aria-hidden="true"
                  data-thread-dot="finished"
                  className="size-2 rounded-full bg-blue-500 ring-2 ring-blue-500/20"
                />
              ) : (
                relativeAge(thread.updatedAt)
              )}
            </span>
          </button>
          <Tooltip>
            <TooltipTrigger
              type="button"
              className="thread-row-archive absolute right-2 flex size-6 items-center justify-center rounded-md text-sidebar-muted outline-none hover:bg-sidebar-active/25 hover:text-sidebar-foreground focus-visible:bg-sidebar-active/25 focus-visible:text-sidebar-foreground"
              disabled={disabled}
              aria-label={`Archive ${label}`}
              onClick={archive}
            >
              <Archive className="size-3.5" />
            </TooltipTrigger>
            <TooltipContent side="right">Archive</TooltipContent>
          </Tooltip>
        </ContextMenuTrigger>
        <ContextMenuContent aria-label="Conversation actions">
          <ContextMenuItem
            onSelect={() => {
              renameRequested.current = true;
            }}
          >
            <Pencil className="size-3.5 text-muted-foreground" />
            Rename…
          </ContextMenuItem>
          <ContextMenuItem onSelect={archive}>
            <Archive className="size-3.5 text-muted-foreground" />
            Archive
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      {renaming && (
        <RenameSidebarThreadDialog
          name={label}
          returnFocus={rowButton}
          onClose={() => setRenaming(false)}
          onRename={(nextName) => onRenameThread(thread.id, nextName)}
        />
      )}
    </>
  );
}

function RenameSidebarThreadDialog({
  name,
  returnFocus,
  onClose,
  onRename,
}: {
  name: string;
  returnFocus: React.RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onRename: (name: string) => void;
}): React.JSX.Element {
  const [draft, setDraft] = useState(name);
  const [open, setOpen] = useState(true);
  const nameInput = useRef<HTMLInputElement>(null);
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      onOpenChangeComplete={(isOpen) => {
        if (!isOpen) onClose();
      }}
    >
      <DialogContent className="max-w-sm" initialFocus={nameInput} finalFocus={returnFocus}>
        <DialogHeader>
          <DialogTitle>Rename conversation</DialogTitle>
          <DialogDescription>The new name appears in the sidebar on this device.</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const nextName = draft.trim();
            if (!nextName) return;
            setOpen(false);
            onRename(nextName);
          }}
        >
          <input
            ref={nameInput}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            aria-label="Conversation name"
            className="h-8 w-full rounded-md border border-input bg-background px-2.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            <Button type="submit" disabled={!draft.trim()}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function useSidebarRoderAgents() {
  const [roderAgents, setRoderAgents] = useState<RoderAgent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const refreshRef = useRef<() => Promise<void>>(async () => undefined);
  useMountEffect(() => {
    let mounted = true;
    let revision = 0;
    async function refresh(): Promise<void> {
      setLoading(true);
      revision = revision + 1;
      const request = revision;
      try {
        const result = await roderAgentsIpc.list();
        if (mounted && request === revision) {
          setRoderAgents(result.roders);
          setError(null);
          setLoading(false);
        }
      } catch (cause) {
        if (mounted && request === revision) {
          setError(cause instanceof Error ? cause.message : String(cause));
          setLoading(false);
        }
      }
    }
    refreshRef.current = refresh;
    const unsubscribe = roderIpc.onNotification((notification) => {
      if (notification.method === "desktop/roders/changed") void refresh();
      // Needs-you counts follow the issue board.
      if (notification.method === "desktop/issues/changed") void useIssuesStore.getState().refresh();
    });
    void refresh();
    void useIssuesStore.getState().refresh();
    return () => {
      mounted = false;
      unsubscribe();
    };
  });
  return { roderAgents, error, loading, refresh: () => refreshRef.current() };
}

/** How many of a Roder's issues wait on the user; nothing when none do. */
export function RoderNeedsYouBadge({ count }: { count: number }): React.JSX.Element | null {
  if (!count) return null;
  return (
    <span
      aria-label={`${count} need you`}
      title={`${count} ${count === 1 ? "issue needs" : "issues need"} you`}
      className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-amber-500 px-1.5 text-sm text-white"
    >
      {count}
    </span>
  );
}

export function RoderAgentLinks({
  roderAgents,
  threadsById,
  indicatorForThread,
  error,
  loading,
  onRetry,
  activeThreadId,
  activeManagement,
  onSelectThread,
}: {
  roderAgents: RoderAgent[];
  threadsById: Map<string, RoderThread>;
  indicatorForThread: (thread: RoderThread | undefined) => ThreadNotificationDot;
  error: string | null;
  loading: boolean;
  onRetry: () => void;
  activeThreadId: string;
  activeManagement: boolean;
  onSelectThread: (threadId: string, kind?: "roder") => void;
}): React.JSX.Element {
  const [expanded, setExpanded] = useState(true);
  const [search, dispatchSearch] = useReducer(sidebarSearchReducer, { open: false, query: "" });
  const workspaces = useRoderStore((state) => state.workspaces);
  const listId = useId();
  const filtered = filterRoderAgents(roderAgents, search.query, workspaces);
  const issueProjects = useIssuesStore((state) => state.projects);
  const issues = useIssuesStore((state) => state.issues);
  return (
    <section aria-label="Roders">
      <div className="flex h-7 items-center gap-1 text-sidebar-heading">
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-label={expanded ? "Collapse Roders" : "Expand Roders"}
          className="flex size-6 shrink-0 items-center justify-center rounded-md hover:bg-sidebar-active/20 focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => {
            setExpanded(!expanded);
            dispatchSearch({ type: "close" });
          }}
        >
          {expanded ? (
            <ChevronDown aria-hidden="true" className="size-3.5" />
          ) : (
            <ChevronRight aria-hidden="true" className="size-3.5" />
          )}
        </button>
        <h2 className="min-w-0 flex-1 text-base font-medium">
          <Link
            to="/roders"
            search={{ create: undefined }}
            aria-current={activeManagement ? "page" : undefined}
            className={cn(
              "flex h-7 items-center gap-1 rounded-lg px-1 hover:bg-sidebar-active/20 focus-visible:ring-2 focus-visible:ring-ring",
              activeManagement && "bg-sidebar-active/20 text-sidebar-active-foreground",
            )}
          >
            <span className="truncate">Roders</span>
            <span className="ml-auto text-sm text-sidebar-muted">{roderAgents.length}</span>
          </Link>
        </h2>
        <button
          type="button"
          aria-label={search.open ? "Close Roder search" : "Search Roders"}
          aria-expanded={search.open}
          className="flex size-6 shrink-0 items-center justify-center rounded-md hover:bg-sidebar-active/25 focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => {
            setExpanded(true);
            dispatchSearch({ type: search.open ? "close" : "open" });
          }}
        >
          <Search className="size-4" />
        </button>
        <Link
          to="/roders"
          search={{ create: true }}
          aria-label="Add Roder"
          title="Add Roder"
          className="mr-1 flex size-6 shrink-0 items-center justify-center rounded-md hover:bg-sidebar-active/25 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus className="size-4" />
        </Link>
      </div>
      <div id={listId} hidden={!expanded} className="mt-1 space-y-1">
        <SidebarSearchField
          search={search}
          label="Search Roders"
          onChange={(query) => dispatchSearch({ type: "query", query })}
          onClose={() => dispatchSearch({ type: "close" })}
        />
        <div className="space-y-0.5">
          {filtered.map((roderAgent) => {
            const agentThread = threadsById.get(roderAgent.threadId);
            const running = isThreadRunning(agentThread);
            const indicator = indicatorForThread(agentThread);
            return (
              <SidebarRowButton
                key={roderAgent.id}
                className={cn(
                  "h-11 focus-visible:ring-2 focus-visible:ring-ring",
                  roderAgent.threadId === activeThreadId && "bg-sidebar-active/20 text-sidebar-active-foreground",
                )}
                onClick={() => onSelectThread(roderAgent.threadId, "roder")}
              >
                <RoderAgentAvatar id={roderAgent.id} sprite={roderAgent.sprite} />
                <span className="min-w-0 flex-1" title={roderAgent.mission}>
                  <span className="block truncate">{roderAgent.name}</span>
                  <span className="block truncate text-sm font-normal text-sidebar-muted">{roderAgent.mission}</span>
                </span>
                <RoderNeedsYouBadge count={roderNeedsYouCount(roderAgent, issueProjects, issues)} />
                {indicator === "attention" ? (
                  <span
                    className="flex size-5 shrink-0 items-center justify-center"
                    aria-label="Needs approval or answer"
                    title="Needs approval or answer"
                  >
                    <span
                      aria-hidden="true"
                      data-thread-dot="attention"
                      className="size-2 rounded-full bg-orange-500 ring-2 ring-orange-500/25"
                    />
                  </span>
                ) : running ? (
                  <span className="flex size-5 shrink-0 items-center justify-center" aria-label="Turn running">
                    <DotMatrixSpinner />
                  </span>
                ) : indicator === "finished" ? (
                  <span
                    className="flex size-5 shrink-0 items-center justify-center"
                    aria-label="Finished, unread"
                    title="Finished, unread"
                  >
                    <span
                      aria-hidden="true"
                      data-thread-dot="finished"
                      className="size-2 rounded-full bg-blue-500 ring-2 ring-blue-500/20"
                    />
                  </span>
                ) : null}
              </SidebarRowButton>
            );
          })}
        </div>
        {loading && !roderAgents.length ? (
          <p role="status" className="px-2.5 text-sm text-sidebar-muted">
            Loading Roders…
          </p>
        ) : null}
        {!loading && !error && !filtered.length && (roderAgents.length > 0 || !activeManagement) ? (
          <div className="px-2.5 text-sm text-sidebar-muted">
            {roderAgents.length ? "No matching Roders" : <p>No Roders yet. Use + to add one.</p>}
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="px-2.5 py-1 text-sm text-destructive">
            Couldn’t load Roders: {error}{" "}
            <button
              type="button"
              className="rounded-md underline focus-visible:ring-2 focus-visible:ring-ring"
              onClick={onRetry}
            >
              Retry
            </button>
          </p>
        ) : null}
      </div>
    </section>
  );
}

function SidebarRowButton({
  children,
  className,
  disabled = false,
  onClick,
}: {
  children: React.ReactNode;
  className?: string;
  disabled?: boolean;
  onClick?: () => void;
}): React.JSX.Element {
  return (
    <button
      type="button"
      className={cn(
        "squircle-corners flex h-8 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-base font-medium text-sidebar-foreground outline-none hover:bg-sidebar-active/20 disabled:pointer-events-none",
        className,
      )}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function relativeAge(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return "";
  }
  const normalized = normalizedTimestamp(timestamp);
  const diffMs = Math.max(0, Date.now() - normalized);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diffMs < hour) {
    return `${Math.max(1, Math.floor(diffMs / minute))}m`;
  }
  if (diffMs < day) {
    return `${Math.floor(diffMs / hour)}h`;
  }
  return `${Math.floor(diffMs / day)}d`;
}

function normalizedTimestamp(timestamp: number): number {
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return 0;
  }
  return timestamp < 1_000_000_000_000 ? timestamp * 1000 : timestamp;
}
