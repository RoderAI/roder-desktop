import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { LayoutAlignLeftIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Bot, Check, ChevronDown, Cloud, FileDiff, Folder, MessageSquare, Network, Target, Trash2 } from "lucide-react";
import { useState } from "react";
import type { ActiveRemoteWorkspace } from "@/lib/cloud-machines";
import type { RoderStatus, RoderThread, RoderThreadGoal } from "@/types/roder";
import { Button } from "@/components/ui/button";
import { RemoteRunnerPopover } from "@/components/remote-runner-popover";
import { ThreadCostPopover } from "@/components/thread-cost-popover";
import { chromeIconButtonClassNameForState } from "@/components/ui/chrome-icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { currentPlatform, shortcutLabel } from "@/lib/platform-shortcuts";
import { useRoderStore } from "@/stores/roder-store";
import { cn } from "@/lib/utils";
import type { RouteWorkspacePanel } from "@/lib/route-search";
import {
  normalizeWorkspacePath,
  normalizedTimestamp,
  workspaceName,
  type FolderOption,
} from "@/lib/workspace-thread-options";

export type WorkspacePanel = RouteWorkspacePanel | null;

type WorkspacePanelToggleButtonProps = {
  open: boolean;
  className?: string;
  onToggle: () => void;
};

type ReviewChangesActionProps = {
  label: string;
  additions: number;
  deletions: number;
  onReview: () => void;
};

function ReviewChangesAction({ label, additions, deletions, onReview }: ReviewChangesActionProps): React.JSX.Element {
  return (
    <Button
      variant="ghost"
      size="sm"
      className="no-drag h-7 shrink-0 px-2 text-sm"
      onClick={onReview}
      aria-label={`Review changes: ${label}`}
      title={`Review changes: ${label}`}
    >
      <FileDiff aria-hidden="true" />
      <span>Review</span>
      {(additions > 0 || deletions > 0) && (
        <span className="flex gap-1 tabular-nums" aria-label={`${additions} additions, ${deletions} deletions`}>
          <span className="text-emerald-600">+{additions}</span>
          <span className="text-destructive">-{deletions}</span>
        </span>
      )}
    </Button>
  );
}

type SubagentsActionProps = {
  total: number;
  active: number;
  isSwarm?: boolean;
  onOpen: () => void;
};

function SubagentsAction({ total, active, isSwarm = false, onOpen }: SubagentsActionProps): React.JSX.Element {
  const label = isSwarm ? "Swarm" : "Subagents";
  const summary = active > 0 ? `${total} total, ${active} active` : `${total} total`;
  return (
    <Button
      variant="ghost"
      size="sm"
      className="no-drag h-7 shrink-0 px-2 text-sm"
      onClick={onOpen}
      aria-label={`${label}: ${summary}`}
      title={`${label} (${summary})`}
    >
      {isSwarm ? <Network aria-hidden="true" /> : <Bot aria-hidden="true" />}
      <span>{label}</span>
      <span className="rounded-md bg-muted/40 px-1.5 text-sm tabular-nums text-muted-foreground">{total}</span>
      {active > 0 && (
        <span className="inline-flex items-center gap-1 tabular-nums text-emerald-600">
          <span className="size-1.5 rounded-full bg-emerald-600" aria-hidden="true" />
          <span>{active} active</span>
        </span>
      )}
    </Button>
  );
}

type TopBarProps = {
  thread?: RoderThread;
  goal?: RoderThreadGoal | null;
  pageTitle?: string | null;
  platform?: string;
  reviewChanges?: ReviewChangesActionProps;
  subagentsSummary?: SubagentsActionProps;
  threads: RoderThread[];
  folders: FolderOption[];
  activeFolderPath: string;
  remoteWorkspace?: ActiveRemoteWorkspace | null;
  status: RoderStatus;
  workspacePanelOpen: boolean;
  workspacePanelToggleVisible?: boolean;
  extensionSidebarVisible?: boolean;
  sidebarOpen: boolean;
  placement: "content" | "window";
  onNewProject: () => void;
  onNewThread: () => void;
  onOpenBrowserPreview?: (url: string) => void;
  onOpenCommandPalette?: () => void;
  onOpenFileSearch?: () => void;
  onOpenSettings: () => void;
  onRestart: () => void;
  onToggleSidebar: () => void;
  onSelectFolder: (path: string) => void;
  onSelectThread: (threadId: string) => void;
  onToggleWorkspacePanelShell: () => void;
};

export function TopBar({
  thread,
  goal,
  pageTitle = null,
  platform = currentPlatform(),
  reviewChanges,
  subagentsSummary,
  threads,
  folders,
  activeFolderPath,
  remoteWorkspace = null,
  status,
  workspacePanelOpen,
  workspacePanelToggleVisible = true,
  extensionSidebarVisible = false,
  sidebarOpen,
  placement,
  onNewProject,
  onNewThread,
  onOpenBrowserPreview,
  onOpenCommandPalette,
  onOpenFileSearch,
  onOpenSettings,
  onRestart,
  onToggleSidebar,
  onSelectFolder,
  onSelectThread,
  onToggleWorkspacePanelShell,
}: TopBarProps): React.JSX.Element {
  const activeFolder = folders.find(
    (folder) => normalizeWorkspacePath(folder.path) === normalizeWorkspacePath(activeFolderPath),
  );
  const activeFolderLabel = remoteWorkspace?.label ?? activeFolder?.name ?? workspaceName(activeFolderPath);
  const breadcrumbTitle = remoteWorkspace
    ? `${remoteWorkspace.providerId} · ${remoteWorkspace.targetName}:${remoteWorkspace.workspacePath} / ${threadTitle(thread)}`
    : `${activeFolderPath} / ${threadTitle(thread)}`;
  const isWindowTopBar = placement === "window";
  const isFullPageWindowTopBar = isWindowTopBar && Boolean(pageTitle);
  const goalLabel = goal?.objective.trim() ?? "";
  const runEditCommand = (command: "cut" | "copy" | "paste" | "selectAll") => {
    if (typeof document !== "undefined" && typeof document.execCommand === "function") {
      document.execCommand(command);
    }
  };
  const fileMenuItems: WindowMenuItem[] = [
    { label: "New Agent", shortcut: shortcutLabel(platform, "N"), onSelect: onNewThread },
    { label: "Open Project...", shortcut: shortcutLabel(platform, "O"), onSelect: onNewProject },
    ...(onOpenCommandPalette
      ? [{ label: "Command Palette...", shortcut: shortcutLabel(platform, "K"), onSelect: onOpenCommandPalette }]
      : []),
    ...(onOpenFileSearch
      ? [{ label: "Find File...", shortcut: shortcutLabel(platform, "P"), onSelect: onOpenFileSearch }]
      : []),
    { label: "Settings...", shortcut: shortcutLabel(platform, ","), onSelect: onOpenSettings },
    { label: "Quit", onSelect: () => window.close() },
  ];
  const editMenuItems: WindowMenuItem[] = [
    { label: "Cut", shortcut: shortcutLabel(platform, "X"), onSelect: () => runEditCommand("cut") },
    { label: "Copy", shortcut: shortcutLabel(platform, "C"), onSelect: () => runEditCommand("copy") },
    { label: "Paste", shortcut: shortcutLabel(platform, "V"), onSelect: () => runEditCommand("paste") },
    { label: "Select All", shortcut: shortcutLabel(platform, "A"), onSelect: () => runEditCommand("selectAll") },
  ];
  const viewMenuItems: WindowMenuItem[] = [
    ...(onOpenCommandPalette
      ? [{ label: "Command Palette...", shortcut: shortcutLabel(platform, "K"), onSelect: onOpenCommandPalette }]
      : []),
    {
      label: sidebarOpen ? "Hide sidebar" : "Show sidebar",
      shortcut: shortcutLabel(platform, "B"),
      onSelect: onToggleSidebar,
    },
  ];
  if (workspacePanelToggleVisible && !isFullPageWindowTopBar) {
    viewMenuItems.push({
      label: workspacePanelOpen ? "Hide workspace panel" : "Show workspace panel",
      shortcut: shortcutLabel(platform, "B", { mod: true, shift: true }),
      onSelect: onToggleWorkspacePanelShell,
    });
  }
  const windowMenuItems: WindowMenuItem[] = [
    { label: "Toggle Sidebar", shortcut: shortcutLabel(platform, "B"), onSelect: onToggleSidebar },
    ...(workspacePanelToggleVisible && !isFullPageWindowTopBar
      ? [
          {
            label: "Toggle Right Panel",
            shortcut: shortcutLabel(platform, "B", { mod: true, shift: true }),
            onSelect: onToggleWorkspacePanelShell,
          },
        ]
      : []),
    { label: "Close Window", onSelect: () => window.close() },
  ];
  const helpMenuItems: WindowMenuItem[] = [
    ...(onOpenCommandPalette
      ? [{ label: "Command Palette...", shortcut: shortcutLabel(platform, "K"), onSelect: onOpenCommandPalette }]
      : []),
    { label: "Settings...", shortcut: shortcutLabel(platform, ","), onSelect: onOpenSettings },
    { label: "Restart Engine", onSelect: onRestart },
  ];

  if (isWindowTopBar) {
    return (
      <header
        className={cn(
          "drag-region grid h-12 shrink-0 select-none grid-cols-3 items-center gap-3 border-b border-border/70 bg-background/95 pl-2 text-muted-foreground",
          platform === "win32" ? "pr-44" : "pr-3",
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            className={cn(chromeIconButtonClassNameForState(false), "size-7 rounded-full [&_svg]:size-4")}
            aria-label={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
            title={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
            onClick={onToggleSidebar}
          >
            <HugeiconsIcon icon={LayoutAlignLeftIcon} strokeWidth={1.7} />
          </Button>
          <nav
            className="no-drag flex min-w-0 items-center gap-1 text-sm text-muted-foreground"
            aria-label="Window menu"
          >
            <WindowMenuButton label="File" items={fileMenuItems} />
            <WindowMenuButton label="Edit" items={editMenuItems} />
            <WindowMenuButton label="View" items={viewMenuItems} />
            <WindowMenuButton label="Window" items={windowMenuItems} />
            <WindowMenuButton label="Help" items={helpMenuItems} />
          </nav>
        </div>
        <div className="flex min-w-0 items-center justify-center">
          {isFullPageWindowTopBar ? (
            <h1 className="truncate text-sm font-semibold capitalize text-foreground">{pageTitle}</h1>
          ) : sidebarOpen ? (
            <h1
              className="drag-region flex min-w-0 max-w-full items-center justify-center gap-1.5 text-sm"
              title={breadcrumbTitle}
            >
              {remoteWorkspace && <Cloud className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
              <span className="max-w-[40%] shrink-0 truncate font-medium text-muted-foreground">
                {activeFolderLabel}
              </span>
              <span className="shrink-0 text-muted-foreground/55" aria-hidden="true">
                /
              </span>
              <span className="min-w-0 truncate font-semibold text-foreground">{threadTitle(thread)}</span>
              <GoalBreadcrumb goal={goal} threadId={thread?.id} constrain />
            </h1>
          ) : (
            <CollapsedBreadcrumb
              thread={thread}
              goal={goal}
              threads={threads}
              folders={folders}
              activeFolder={activeFolder}
              activeFolderPath={activeFolderPath}
              onSelectFolder={onSelectFolder}
              onSelectThread={onSelectThread}
            />
          )}
        </div>
        <div className="flex min-w-0 items-center justify-end gap-2">
          {!isFullPageWindowTopBar && remoteWorkspace && status.state === "ready" && (
            <RemoteRunnerPopover
              key={remoteWorkspace.workspaceId}
              remoteWorkspace={remoteWorkspace}
              onOpenBrowserPreview={onOpenBrowserPreview}
            />
          )}
          {!isFullPageWindowTopBar && subagentsSummary && subagentsSummary.total > 0 && (
            <SubagentsAction {...subagentsSummary} />
          )}
          {!isFullPageWindowTopBar && reviewChanges && <ReviewChangesAction {...reviewChanges} />}
          {!isFullPageWindowTopBar && thread && status.state === "ready" && (
            <ThreadCostPopover key={thread.id} threadId={thread.id} />
          )}
          {(status.state === "error" || status.state === "stopped") && (
            <Button variant="outline" size="sm" onClick={onRestart}>
              Restart
            </Button>
          )}
          {!isFullPageWindowTopBar && workspacePanelToggleVisible && (
            <WorkspacePanelToggleButton
              open={workspacePanelOpen}
              className={cn("size-7 rounded-full [&_svg]:size-4", extensionSidebarVisible && "mr-12")}
              onToggle={onToggleWorkspacePanelShell}
            />
          )}
        </div>
      </header>
    );
  }

  return (
    <header
      className={cn(
        "drag-region flex min-w-0 shrink-0 items-center overflow-hidden border-b text-muted-foreground",
        "h-(--desktop-header-height) border-border pr-12",
        sidebarOpen ? "pl-5" : "pl-0",
      )}
    >
      {!sidebarOpen && <div className="shrink-0 basis-[148px]" aria-hidden="true" />}
      <Button
        variant="ghost"
        size="icon"
        className={cn(
          chromeIconButtonClassNameForState(false),
          "fixed left-20 top-[11px] z-40 size-7 translate-x-2 rounded-full [&_svg]:size-4",
        )}
        aria-label={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
        title={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
        onClick={onToggleSidebar}
      >
        <HugeiconsIcon icon={LayoutAlignLeftIcon} strokeWidth={1.7} />
      </Button>
      <div className="flex min-w-0 flex-1 items-center gap-3 overflow-hidden">
        {sidebarOpen ? (
          <h1 className="flex min-w-0 flex-1 items-baseline gap-1.5 overflow-hidden text-base" title={breadcrumbTitle}>
            {remoteWorkspace && (
              <Cloud className="size-3.5 shrink-0 self-center text-muted-foreground" aria-hidden="true" />
            )}
            <span className="max-w-48 shrink-0 truncate font-normal text-muted-foreground">{activeFolderLabel}</span>
            <span className="shrink-0 text-muted-foreground/60" aria-hidden="true">
              /
            </span>
            <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
              <span
                className={cn(
                  "thread-title-breadcrumb min-w-0 truncate font-semibold text-foreground",
                  goalLabel ? "shrink" : "flex-1",
                )}
              >
                {threadTitle(thread)}
              </span>
              <GoalBreadcrumb goal={goal} threadId={thread?.id} constrain />
            </span>
          </h1>
        ) : (
          <CollapsedBreadcrumb
            thread={thread}
            goal={goal}
            threads={threads}
            folders={folders}
            activeFolder={activeFolder}
            activeFolderPath={activeFolderPath}
            onSelectFolder={onSelectFolder}
            onSelectThread={onSelectThread}
          />
        )}
      </div>
      <div
        className={cn(
          "no-drag ml-auto flex items-center gap-2",
          extensionSidebarVisible && workspacePanelToggleVisible && "mr-12",
        )}
      >
        {remoteWorkspace && status.state === "ready" && (
          <RemoteRunnerPopover
            key={remoteWorkspace.workspaceId}
            remoteWorkspace={remoteWorkspace}
            onOpenBrowserPreview={onOpenBrowserPreview}
          />
        )}
        {subagentsSummary && subagentsSummary.total > 0 && <SubagentsAction {...subagentsSummary} />}
        {reviewChanges && <ReviewChangesAction {...reviewChanges} />}
        {thread && status.state === "ready" && <ThreadCostPopover key={thread.id} threadId={thread.id} />}
        {(status.state === "error" || status.state === "stopped") && (
          <Button variant="outline" size="sm" onClick={onRestart}>
            Restart
          </Button>
        )}
        {workspacePanelToggleVisible && (
          <WorkspacePanelToggleButton
            open={workspacePanelOpen}
            className={cn(
              "fixed top-[11px] z-[100] size-7 rounded-full pointer-events-auto [&_svg]:size-4",
              extensionSidebarVisible ? "right-14" : "right-2",
            )}
            onToggle={onToggleWorkspacePanelShell}
          />
        )}
      </div>
    </header>
  );
}

export function WorkspacePanelToggleButton({
  open,
  className,
  onToggle,
}: WorkspacePanelToggleButtonProps): React.JSX.Element {
  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn(chromeIconButtonClassNameForState(open), className)}
      aria-label={open ? "Hide workspace panel" : "Show workspace panel"}
      title={open ? "Hide workspace panel" : "Show workspace panel"}
      onClick={onToggle}
    >
      <HugeiconsIcon icon={LayoutAlignLeftIcon} className="rotate-180" strokeWidth={1.7} />
    </Button>
  );
}

type WindowMenuItem = {
  label: string;
  shortcut?: string;
  disabled?: boolean;
  onSelect?: () => void;
};

function WindowMenuButton({ label, items }: { label: string; items: WindowMenuItem[] }): React.JSX.Element {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="no-drag rounded-md px-2 py-1 outline-none hover:bg-accent hover:text-foreground data-[popup-open]:bg-accent data-[popup-open]:text-foreground">
        {label}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="bottom" sideOffset={4} className="w-56 rounded-lg p-1">
        <DropdownMenuGroup>
          {items.map((item) => (
            <DropdownMenuItem
              key={item.label}
              disabled={item.disabled}
              className="flex h-8 items-center justify-between gap-3 rounded-md text-sm disabled:opacity-50"
              onSelect={() => item.onSelect?.()}
            >
              <span>{item.label}</span>
              {item.shortcut ? <span className="text-xs text-muted-foreground">{item.shortcut}</span> : null}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function CollapsedBreadcrumb({
  thread,
  goal,
  threads,
  folders,
  activeFolder,
  activeFolderPath,
  onSelectFolder,
  onSelectThread,
}: {
  thread?: RoderThread;
  goal?: RoderThreadGoal | null;
  threads: RoderThread[];
  folders: FolderOption[];
  activeFolder?: FolderOption;
  activeFolderPath: string;
  onSelectFolder: (path: string) => void;
  onSelectThread: (threadId: string) => void;
}): React.JSX.Element {
  const activeFolderLabel = activeFolder?.name ?? workspaceName(activeFolderPath);
  const activeFolderKey = normalizeWorkspacePath(activeFolder?.path ?? activeFolderPath);
  return (
    <div className="no-drag flex min-w-0 max-w-full items-center gap-1.5 overflow-hidden rounded-full bg-card/70 p-1 text-base shadow-sm ring-1 ring-border/70">
      <DropdownMenu>
        <DropdownMenuTrigger
          className="flex h-7 min-w-0 max-w-[220px] shrink items-center gap-2 rounded-full px-2.5 text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-accent-foreground data-[popup-open]:bg-accent"
          aria-label={`Choose folder: ${activeFolderLabel}`}
          title={activeFolder?.path ?? activeFolderPath}
        >
          <Folder className="size-3.5 shrink-0" />
          <span className="truncate text-foreground">{activeFolderLabel}</span>
          <ChevronDown className="size-3.5 shrink-0 opacity-70" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="bottom" sideOffset={8} className="w-[340px] rounded-xl p-1.5">
          <DropdownMenuGroup className="max-h-[300px] overflow-y-auto">
            <div className="px-2 pb-1 pt-1 text-base font-medium text-muted-foreground">Folders</div>
            {folders.length > 0 ? (
              folders.map((folder) => {
                const selected = normalizeWorkspacePath(folder.path) === activeFolderKey;
                return (
                  <DropdownMenuItem
                    key={folder.path}
                    selected={selected}
                    className="h-10 rounded-lg px-2 text-base"
                    onSelect={() => onSelectFolder(folder.path)}
                  >
                    <Folder className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate text-foreground">{folder.name}</span>
                    <span className="shrink-0 text-base text-muted-foreground">{folder.threadCount} threads</span>
                    {selected && <Check className="size-3.5 shrink-0 text-primary" />}
                  </DropdownMenuItem>
                );
              })
            ) : (
              <div className="px-2 py-4 text-base text-muted-foreground">No folders yet</div>
            )}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <span className="select-none text-muted-foreground/60">/</span>
      <DropdownMenu>
        <DropdownMenuTrigger
          className="flex h-7 min-w-0 max-w-[280px] shrink items-center gap-2 rounded-full px-2.5 text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-accent-foreground data-[popup-open]:bg-accent"
          aria-label={`Choose thread: ${threadTitle(thread)}`}
          title={threadTitle(thread)}
        >
          <MessageSquare className="size-3.5 shrink-0" />
          <span className="truncate text-foreground">{threadTitle(thread)}</span>
          <ChevronDown className="size-3.5 shrink-0 opacity-70" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="bottom" sideOffset={8} className="w-[380px] rounded-xl p-1.5">
          <DropdownMenuGroup className="max-h-[320px] overflow-y-auto">
            <div className="px-2 pb-1 pt-1 text-base font-medium text-muted-foreground">
              Threads in {activeFolderLabel}
            </div>
            {threads.length > 0 ? (
              threads.map((item) => {
                const selected = item.id === thread?.id;
                return (
                  <DropdownMenuItem
                    key={item.id}
                    selected={selected}
                    className="h-10 rounded-lg px-2 text-base"
                    onSelect={() => onSelectThread(item.id)}
                  >
                    <MessageSquare className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate text-foreground">{threadTitle(item)}</span>
                    <span className="shrink-0 text-base text-muted-foreground">{relativeAge(item.updatedAt)}</span>
                    {selected && <Check className="size-3.5 shrink-0 text-primary" />}
                  </DropdownMenuItem>
                );
              })
            ) : (
              <div className="px-2 py-4 text-base text-muted-foreground">No threads in this folder yet</div>
            )}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <GoalBreadcrumb goal={goal} threadId={thread?.id} constrain />
    </div>
  );
}

function GoalBreadcrumb({
  constrain = false,
  goal,
  threadId,
}: {
  constrain?: boolean;
  goal?: RoderThreadGoal | null;
  threadId?: string;
}): React.JSX.Element | null {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!goal) {
    return null;
  }
  const label = goal.objective.trim();
  if (!label) {
    return null;
  }
  const effectiveThreadId = threadId || goal.threadId;

  function handleOpenChange(nextOpen: boolean): void {
    setOpen(nextOpen);
    if (nextOpen) {
      setDraft(label);
      setError(null);
    }
  }

  async function saveGoal(): Promise<void> {
    const trimmed = draft.trim();
    if (!trimmed || !effectiveThreadId || saving) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = (await window.roderDesktop.request("thread/goal/set", {
        threadId: effectiveThreadId,
        objective: trimmed,
      })) as { goal?: RoderThreadGoal | null } | null;
      const updatedGoal: RoderThreadGoal = result?.goal ?? {
        ...goal!,
        objective: trimmed,
        updatedAt: new Date().toISOString(),
      };
      useRoderStore.setState((state) => ({
        threadGoalsByThread: {
          ...state.threadGoalsByThread,
          [effectiveThreadId]: updatedGoal,
        },
      }));
      setOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  }

  async function clearGoal(): Promise<void> {
    if (!effectiveThreadId || saving) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await window.roderDesktop.request("thread/goal/clear", { threadId: effectiveThreadId });
      useRoderStore.setState((state) => {
        const { [effectiveThreadId]: _removed, ...rest } = state.threadGoalsByThread;
        return { threadGoalsByThread: rest };
      });
      setOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <span className="shrink-0 text-muted-foreground/60" aria-hidden="true">
        /
      </span>
      <PopoverPrimitive.Root open={open} onOpenChange={handleOpenChange}>
        <PopoverPrimitive.Trigger
          aria-label={`Goal: ${label}`}
          title={label}
          className={cn(
            "goal-breadcrumb-indicator no-drag inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-normal text-muted-foreground outline-none transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
            constrain ? "min-w-0 max-w-60 shrink truncate" : "shrink-0 whitespace-nowrap",
          )}
        >
          <Target className="size-3 shrink-0 opacity-75" aria-hidden="true" />
          <span className="truncate">{label}</span>
        </PopoverPrimitive.Trigger>
        <PopoverPrimitive.Portal>
          <PopoverPrimitive.Positioner align="start" side="bottom" sideOffset={8} className="z-50">
            <PopoverPrimitive.Popup className="no-drag w-80 rounded-xl bg-popover p-3 text-base text-popover-foreground shadow-lg ring-1 ring-foreground/10 outline-none">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-foreground">Thread goal</span>
                <span className="rounded-md bg-muted/50 px-1.5 py-0.5 text-xs capitalize text-muted-foreground">
                  {goal.status}
                </span>
              </div>
              <form
                className="mt-2.5 flex flex-col gap-2.5"
                onSubmit={(event) => {
                  event.preventDefault();
                  void saveGoal();
                }}
              >
                <input
                  type="text"
                  aria-label="Thread goal objective"
                  value={draft}
                  disabled={saving}
                  onChange={(event) => setDraft(event.currentTarget.value)}
                  className="h-8 w-full rounded-lg bg-background px-2.5 text-base text-foreground ring-1 ring-border/70 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                {error ? (
                  <p role="alert" className="text-xs text-destructive">
                    {error}
                  </p>
                ) : null}
                <div className="flex items-center justify-between gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={saving}
                    className="text-destructive hover:text-destructive"
                    onClick={() => void clearGoal()}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    Clear goal
                  </Button>
                  <Button type="submit" size="sm" disabled={saving || !draft.trim()}>
                    Save
                  </Button>
                </div>
              </form>
            </PopoverPrimitive.Popup>
          </PopoverPrimitive.Positioner>
        </PopoverPrimitive.Portal>
      </PopoverPrimitive.Root>
    </>
  );
}

function threadTitle(thread: RoderThread | undefined): string {
  if (!thread) {
    return "New Agent";
  }
  return thread.name ?? (thread.preview || "Untitled agent");
}

function relativeAge(timestamp: number): string {
  const normalized = normalizedTimestamp(timestamp);
  if (normalized <= 0) {
    return "";
  }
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
