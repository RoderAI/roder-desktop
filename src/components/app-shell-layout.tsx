import { Outlet } from "@tanstack/react-router";
import { PanelLeft } from "lucide-react";
import type { FullPageRoute } from "@/lib/route-selection";
import { useLayoutEffect, useRef, useState } from "react";
import {
  Group,
  Panel,
  Separator,
  useDefaultLayout,
  useGroupRef,
  usePanelRef,
  type Layout,
  type LayoutChangedMeta,
  type PanelSize,
} from "react-resizable-panels";
import { AppSidebar, useSidebarRoderAgents } from "@/components/app-sidebar";
import { RoderAgentThreadContext } from "@/components/app-shell-context";
import { CommandPaletteDialog, type CommandPaletteRouteTarget } from "@/components/command-palette-dialog";
import { FileSearchDialog } from "@/components/file-search-dialog";
import { ProjectConfigDialog } from "@/components/project-config-dialog";
import { LinkOpenerProvider } from "@/components/markdown-link";
import { ProjectPickerDialog } from "@/components/project-picker-dialog";
import { ExtensionActivityRail } from "@/components/extensions/extension-activity-rail";
import {
  renderRightWorkspacePanel,
  rightWorkspacePanelEntriesForThread,
} from "@/components/right-workspace-panel-registry";
import { RightWorkspacePanelShell } from "@/components/right-workspace-panel-shell";
import { TopBar, WorkspacePanelToggleButton, type WorkspacePanel } from "@/components/top-bar";
import type { ThreadHunkSummary } from "@/hooks/use-thread-hunk-summary";
import { reviewTurnChangeLabel, type ReviewTurnChangeSummary } from "@/lib/review-changes";
import {
  canShowWorkspacePanelForGroupWidth,
  clampSidebarWidth,
  mainPanelMinWidth,
  nativeWindowMinWidth,
  shouldRenderWorkspacePanel,
  sidebarWidthBounds,
  workspacePanelMaxOpenWidthForGroup,
} from "@/lib/app-shell-layout";
import { isRemoteWorkspaceId, type ActiveRemoteWorkspace } from "@/lib/cloud-machines";
import { getSidebarExtensions } from "@/lib/extension-sidebar";
import {
  filePanelWorkspaceFilesAvailable,
  type FilePanelIndexedPath,
  type FilePanelSelectionIntent,
} from "@/lib/file-panel";
import type { ProjectRoderAgentConfig } from "@/lib/project-roder-agent";
import { toolPanelWidthBounds, type RouteReviewScope, type RouteWorkspacePanel } from "@/lib/route-search";
import { useExtensionsStore } from "@/stores/extensions-store";
import { cn } from "@/lib/utils";
import type { FolderOption } from "@/lib/workspace-thread-options";
import type { DesktopAttachment, RoderStatus, RoderThread, RoderThreadGoal, WorkspaceRoot } from "@/types/roder";

const contentPanelId = "thread-content";
const workspacePanelId = "workspace-panel";
// Bumped to invalidate any persisted three-panel layout from when the sidebar lived in the group.
const layoutId = "app-shell-workspace-v2";
const workspaceLayoutPanelIds = [contentPanelId, workspacePanelId];
const shellLayoutAnimationMs = 220;
const sidebarPanelWidthStorageKey = "roder:app-shell:sidebar-panel-width";
const resizeHandleClassName =
  "no-drag relative z-30 -ml-1 -mr-1 h-full w-2 cursor-col-resize bg-transparent after:absolute after:inset-y-0 after:left-1/2 after:w-px after:-translate-x-1/2 after:bg-transparent after:transition-colors after:content-[''] hover:after:bg-input active:after:bg-input focus-visible:after:bg-ring";

type ShellAnimationState = {
  animating: boolean;
  frozenWorkspacePanelWidth: number | null;
};

export type AppShellLayoutProps = {
  activeThread?: RoderThread;
  activeThreadId: string;
  activeThreadGoal?: RoderThreadGoal | null;
  activePanel: WorkspacePanel;
  activeWorkspaceCwd: string;
  activeWorkspaceRef: { workspaceId: string; rootId: string };
  activeWorkspaceRoots: WorkspaceRoot[];
  activeRemoteWorkspace?: ActiveRemoteWorkspace | null;
  folderOptions: FolderOption[];
  isPluginsRoute: boolean;
  fullPageRoute?: FullPageRoute | null;
  hunkSummary: ThreadHunkSummary;
  latestReviewChanges?: { turnId: string; summary: ReviewTurnChangeSummary };
  subagentsSummary?: { total: number; active: number; isSwarm?: boolean };
  hasMoreThreads: boolean;
  loadingMoreThreads: boolean;
  panelTabs: RouteWorkspacePanel[];
  commandPaletteOpen?: boolean;
  fileSearchOpen: boolean;
  fileSearchSelectionIntent: FilePanelSelectionIntent | null;
  reviewPath: string;
  reviewScope: RouteReviewScope;
  reviewTurnId: string;
  selectedExtensionId: string | null;
  selectedExtensionPanelId: string | null;
  initialWorkspacePanelWidth: number;
  projectPickerOpen: boolean;
  projectPickerInitialPath: string;
  projectConfigOpen: boolean;
  projectCreating: boolean;
  projectCreationError?: string | null;
  projectCreated?: boolean;
  projectInitialFolders: string[];
  sidebarOpen: boolean;
  status: RoderStatus;
  threadOptions: RoderThread[];
  threads: RoderThread[];
  workspacePanelOpen: boolean;
  onArchiveThread: (threadId: string) => void;
  onLoadMoreThreads: () => void;
  onAttachToComposer: (attachment: DesktopAttachment) => void;
  onCreateProject: (params: ProjectRoderAgentConfig) => Promise<void>;
  onCommandPaletteOpenChange?: (open: boolean) => void;
  onCompactContext?: () => void;
  onFileSearchOpenChange: (open: boolean) => void;
  onFileSearchSelect: (indexedPath: FilePanelIndexedPath) => void;
  onNavigateRoute?: (to: CommandPaletteRouteTarget) => void;
  onProjectConfigOpenChange: (open: boolean) => void;
  onProjectPickerOpenChange: (open: boolean) => void;
  onPickProjectFolder: (path: string) => void;
  onCloseWorkspacePanel: (panel: RouteWorkspacePanel) => void;
  onCloseWorkspacePanelShell: () => void;
  onNewProject: () => void;
  onNewThread: () => void;
  onNewThreadInFolder: (path: string, cloudMachineId?: string) => void;
  onOpenBrowserPreview?: (url: string) => void;
  onOpenPlugins: () => void;
  onOpenWorkspacePanel: (panel: RouteWorkspacePanel) => void;
  onToggleWorkspacePanelShell: () => void;
  onOpenSettings: (section: string) => void;
  onRestart: () => void;
  onSelectExtension: (extensionId: string) => void;
  onSelectFolder: (path: string) => void;
  onSelectThread: (threadId: string, kind?: "roder") => void;
  onSelectWorkspacePanel: (panel: RouteWorkspacePanel) => void;
  onSelectedExtensionPanelChange: (extensionPanel: string) => void;
  onReviewPathChange: (path: string) => void;
  onReviewScopeChange: (scope: RouteReviewScope, turnId?: string) => void;
  onSendPrompt: (prompt: string, attachments: DesktopAttachment[]) => Promise<void>;
  onToggleSidebar: () => void;
};

export function AppShellLayout({
  activeThread,
  activeThreadId,
  activeThreadGoal,
  activePanel,
  activeWorkspaceCwd,
  activeWorkspaceRef,
  activeWorkspaceRoots,
  activeRemoteWorkspace = null,
  folderOptions,
  isPluginsRoute,
  fullPageRoute = isPluginsRoute ? "plugins" : null,
  hunkSummary,
  latestReviewChanges,
  subagentsSummary,
  hasMoreThreads,
  loadingMoreThreads,
  panelTabs,
  commandPaletteOpen = false,
  fileSearchOpen,
  fileSearchSelectionIntent,
  reviewPath,
  reviewScope,
  reviewTurnId,
  selectedExtensionId,
  selectedExtensionPanelId,
  initialWorkspacePanelWidth,
  projectPickerOpen,
  projectPickerInitialPath,
  projectConfigOpen,
  projectCreating,
  projectCreationError,
  projectCreated,
  projectInitialFolders,
  sidebarOpen,
  status,
  threadOptions,
  threads,
  workspacePanelOpen,
  onArchiveThread,
  onLoadMoreThreads,
  onAttachToComposer,
  onCreateProject,
  onCommandPaletteOpenChange = () => {},
  onCompactContext = () => {},
  onFileSearchOpenChange,
  onFileSearchSelect,
  onNavigateRoute = () => {},
  onProjectConfigOpenChange,
  onProjectPickerOpenChange,
  onPickProjectFolder,
  onCloseWorkspacePanel,
  onCloseWorkspacePanelShell,
  onNewProject,
  onNewThread,
  onNewThreadInFolder,
  onOpenBrowserPreview,
  onOpenPlugins,
  onOpenWorkspacePanel,
  onToggleWorkspacePanelShell,
  onOpenSettings,
  onRestart,
  onSelectExtension,
  onSelectFolder,
  onSelectThread,
  onSelectWorkspacePanel,
  onSelectedExtensionPanelChange,
  onReviewPathChange,
  onReviewScopeChange,
  onSendPrompt,
  onToggleSidebar,
}: AppShellLayoutProps): React.JSX.Element {
  const reviewChangesAction = latestReviewChanges && {
    label: reviewTurnChangeLabel(latestReviewChanges.summary),
    additions: latestReviewChanges.summary.additions,
    deletions: latestReviewChanges.summary.deletions,
    onReview: () => onReviewScopeChange("turn", latestReviewChanges.turnId),
  };
  const subagentsAction =
    subagentsSummary && subagentsSummary.total > 0
      ? {
          total: subagentsSummary.total,
          active: subagentsSummary.active,
          isSwarm: subagentsSummary.isSwarm,
          onOpen: () => onOpenWorkspacePanel("subagents"),
        }
      : undefined;
  const roderAgentsState = useSidebarRoderAgents();
  const roderAgentId = roderAgentsState.roderAgents.find((agent) => agent.threadId === activeThreadId)?.id ?? null;
  const panelEntries = rightWorkspacePanelEntriesForThread(roderAgentId);
  const useWindowTopBar = window.roderDesktop.platform !== "darwin";
  const isFullPageRoute = fullPageRoute !== null;
  const fullPageTitle = fullPageRoute === "roders" ? "Roders" : fullPageRoute;
  const workspacePanelRequested = shouldRenderWorkspacePanel({ isPluginsRoute: isFullPageRoute, workspacePanelOpen });
  const extensions = useExtensionsStore((state) => state.extensions);
  const extensionSidebarVisible = !isFullPageRoute && getSidebarExtensions(extensions).length > 0;
  const appChromeGroupRef = useGroupRef();
  const workspacePanelRef = usePanelRef();
  const { defaultLayout, onLayoutChanged: saveLayout } = useDefaultLayout({
    id: layoutId,
    panelIds: workspaceLayoutPanelIds,
  });
  const [sidebarWidth, setSidebarWidth] = useState<number>(() =>
    readStoredSidebarPanelWidth(sidebarWidthBounds.defaultValue),
  );
  const [measuredWorkspacePanelWidthOverride, setMeasuredWorkspacePanelWidthOverride] = useState<number | null>(null);
  const [shellAnimationState, setShellAnimationState] = useState<ShellAnimationState>({
    animating: false,
    frozenWorkspacePanelWidth: null,
  });
  const sidebarWidthRef = useRef<number>(sidebarWidth);
  const measuredWorkspacePanelWidthRef = useRef<number>(initialWorkspacePanelWidth);
  const panelToggleInitializedRef = useRef(false);
  const previousSidebarOpenRef = useRef(sidebarOpen);
  const previousWorkspaceVisibleRef = useRef(false);
  const shellLayoutAnimating = shellAnimationState.animating;
  const measuredWorkspacePanelWidth = measuredWorkspacePanelWidthOverride ?? initialWorkspacePanelWidth;
  const [appChromeGroupElement, setAppChromeGroupElement] = useState<HTMLDivElement | null>(null);
  const [measuredAppChromeGroupWidth, setAppChromeGroupWidth] = useState<number>(() => Math.round(window.innerWidth));
  const appChromeGroupWidth = appChromeGroupElement ? measuredAppChromeGroupWidth : null;
  // The workspace panel shares the group with the main column; the sidebar does not (it is a fixed
  // flex item beside the group), so this only depends on the measured group width.
  const canShowWorkspacePanel =
    appChromeGroupWidth === null
      ? true
      : canShowWorkspacePanelForGroupWidth({
          groupWidth: appChromeGroupWidth,
          workspacePanelMinWidth: toolPanelWidthBounds.min,
        });
  const workspacePanelVisible = workspacePanelRequested && canShowWorkspacePanel;
  const workspacePanelToggleVisible = workspacePanelOpen || canShowWorkspacePanel;
  const workspacePanelMaxOpenWidth = workspacePanelMaxOpenWidthForGroup({
    groupWidth: appChromeGroupWidth,
    workspacePanelMinWidth: toolPanelWidthBounds.min,
    workspacePanelMaxWidth: toolPanelWidthBounds.max,
  });

  useLayoutEffect(() => {
    if (!appChromeGroupElement) {
      return;
    }

    const groupElement = appChromeGroupElement;
    function syncAppChromeGroupWidth(): void {
      setAppChromeGroupWidth(Math.round(groupElement.getBoundingClientRect().width));
    }

    syncAppChromeGroupWidth();
    const resizeObserver = new ResizeObserver(syncAppChromeGroupWidth);
    resizeObserver.observe(groupElement);
    return () => resizeObserver.disconnect();
  }, [appChromeGroupElement]);

  // Expand/collapse only the workspace panel via the resize library. The sidebar is not in the group
  // — its open/close is a pure CSS width animation — so toggling the workspace panel cannot touch it
  // and resizing the window cannot squeeze it. `sidebarOpen` is a dependency only so the shared
  // animation freeze covers the sidebar's width transition too.
  useLayoutEffect(() => {
    const workspacePanel = workspacePanelRef.current;
    const initialized = panelToggleInitializedRef.current;
    const sidebarChanged = previousSidebarOpenRef.current !== sidebarOpen;
    const workspaceChanged = previousWorkspaceVisibleRef.current !== workspacePanelVisible;
    previousSidebarOpenRef.current = sidebarOpen;
    previousWorkspaceVisibleRef.current = workspacePanelVisible;

    if (workspacePanel && (!initialized || workspaceChanged)) {
      if (workspacePanelVisible) {
        workspacePanel.expand();
        workspacePanel.resize(`${workspacePanelMaxOpenWidth}px`);
        const appliedWidth = Math.round(workspacePanel.getSize().inPixels);
        if (appliedWidth > 0) {
          measuredWorkspacePanelWidthRef.current = appliedWidth;
        }
      } else {
        workspacePanel.collapse();
      }
    }

    if (!initialized) {
      panelToggleInitializedRef.current = true;
      return;
    }
    if (!sidebarChanged && !workspaceChanged) {
      return;
    }

    setShellAnimationState({
      animating: true,
      frozenWorkspacePanelWidth: measuredWorkspacePanelWidthRef.current,
    });
  }, [sidebarOpen, workspacePanelMaxOpenWidth, workspacePanelRef, workspacePanelVisible]);

  // Width measurements can change during a transition. Only a new toggle or unmount
  // should cancel the timer that releases the frozen panel width.
  useLayoutEffect(() => {
    if (!shellAnimationState.animating) {
      return;
    }
    const animationTimer = window.setTimeout(() => {
      setShellAnimationState({ animating: false, frozenWorkspacePanelWidth: null });
    }, shellLayoutAnimationMs);
    return () => window.clearTimeout(animationTimer);
  }, [shellAnimationState]);

  // Keep the native window minimum width at "everything beside the main column + the readable main
  // minimum". `chromeWidth` (window width minus the group width) is the sidebar + its handle + the
  // extension rail; it stays constant as the window resizes because only the group (main column)
  // flexes, so there is no feedback loop and the main column can never be squeezed below its minimum.
  // The right workspace panel lives in the group and is never reserved, so it yields first.
  useLayoutEffect(() => {
    if (appChromeGroupWidth === null) {
      return;
    }
    const chromeWidth = Math.max(0, Math.round(window.innerWidth) - appChromeGroupWidth);
    const minWidth = nativeWindowMinWidth({ chromeWidth });
    // Guard against a stale preload bridge (e.g. before a full Electron dev restart) so a missing
    // method can't throw out of this effect.
    if (typeof window.roderDesktop.setMinWindowWidth === "function") {
      void window.roderDesktop.setMinWindowWidth(minWidth);
    }
  }, [appChromeGroupWidth, sidebarOpen, sidebarWidth]);

  useLayoutEffect(() => {
    if (workspacePanelRequested && !canShowWorkspacePanel) {
      onCloseWorkspacePanelShell();
    }
  }, [canShowWorkspacePanel, onCloseWorkspacePanelShell, workspacePanelRequested]);

  useLayoutEffect(() => {
    const group = appChromeGroupRef.current;
    if (
      !group ||
      !workspacePanelVisible ||
      appChromeGroupWidth === null ||
      shellLayoutAnimating ||
      initialWorkspacePanelWidth === toolPanelWidthBounds.defaultValue
    ) {
      return;
    }

    const nextWorkspaceWidth = Math.min(
      toolPanelWidthBounds.max,
      Math.max(toolPanelWidthBounds.min, initialWorkspacePanelWidth),
      Math.max(toolPanelWidthBounds.min, appChromeGroupWidth - mainPanelMinWidth),
    );
    const currentWorkspaceWidth = measuredWorkspacePanelWidthRef.current;
    if (Math.abs(currentWorkspaceWidth - nextWorkspaceWidth) < 2) {
      return;
    }

    const workspacePercent = (nextWorkspaceWidth / appChromeGroupWidth) * 100;
    group.setLayout({
      [contentPanelId]: Math.max(0, 100 - workspacePercent),
      [workspacePanelId]: workspacePercent,
    });
    measuredWorkspacePanelWidthRef.current = nextWorkspaceWidth;
    setMeasuredWorkspacePanelWidthOverride(nextWorkspaceWidth);
  }, [appChromeGroupRef, appChromeGroupWidth, initialWorkspacePanelWidth, shellLayoutAnimating, workspacePanelVisible]);

  function applySidebarWidth(nextWidth: number): void {
    sidebarWidthRef.current = nextWidth;
    setSidebarWidth(nextWidth);
  }

  // Custom drag handle: the sidebar lives outside the resize group, so we drive its width directly.
  // This makes the sidebar width purely user-controlled and structurally independent of the window
  // width (flex-shrink-0 keeps it fixed; only the main column flexes).
  function handleSidebarResizePointerDown(event: React.PointerEvent<HTMLDivElement>): void {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = sidebarWidthRef.current;
    // Reserve the readable main column plus whatever chrome already sits beside the sidebar (its
    // handle, the extension rail) so dragging wider can never squeeze the main column below 500px.
    const chromeBesideSidebar =
      appChromeGroupWidth === null ? 0 : Math.max(0, Math.round(window.innerWidth) - appChromeGroupWidth - startWidth);
    const maxByWindow = Math.max(
      sidebarWidthBounds.min,
      Math.round(window.innerWidth) - chromeBesideSidebar - mainPanelMinWidth,
    );

    function handlePointerMove(moveEvent: PointerEvent): void {
      const proposed = startWidth + (moveEvent.clientX - startX);
      applySidebarWidth(Math.min(clampSidebarWidth(proposed), maxByWindow));
    }
    function handlePointerUp(): void {
      document.body.style.removeProperty("cursor");
      document.body.style.removeProperty("user-select");
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      // Persist once per drag instead of on every pointer move.
      writeStoredSidebarPanelWidth(sidebarWidthRef.current);
    }

    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
  }

  function handleWorkspacePanelResize(panelSize: PanelSize): void {
    if (panelSize.inPixels <= 0 || shellLayoutAnimating) {
      return;
    }
    const nextWidth = Math.round(panelSize.inPixels);
    measuredWorkspacePanelWidthRef.current = nextWidth;
    setMeasuredWorkspacePanelWidthOverride(nextWidth);
  }

  function handleLayoutChanged(layout: Layout, meta: LayoutChangedMeta): void {
    // The group only holds the main column and workspace panel; persist their split only while the
    // workspace panel is open so a collapsed (0px) state never overwrites the user's last real sizes.
    if (workspacePanelVisible) {
      saveLayout(layout, meta);
    }
  }

  // The sidebar is a fixed flex item beside the resizable group (not inside it). flex-shrink-0 keeps
  // its width independent of the window; open/close is a CSS width animation between 0 and its width.
  const sidebarRegion = (
    <div
      className="sidebar-shell-region relative shrink-0 overflow-hidden"
      data-shell-toggle={shellLayoutAnimating ? "true" : undefined}
      style={{ width: sidebarOpen ? sidebarWidth : 0 }}
    >
      <div
        className={cn("sidebar-shell h-full", !sidebarOpen && "invisible pointer-events-none")}
        data-open={sidebarOpen ? "true" : undefined}
        aria-hidden={!sidebarOpen || undefined}
        inert={!sidebarOpen ? true : undefined}
        style={{ width: sidebarWidth }}
      >
        <AppSidebar
          roderAgentsState={roderAgentsState}
          threads={threads}
          activeThreadId={activeThreadId}
          activeView={fullPageRoute ?? "chat"}
          hasMoreThreads={hasMoreThreads}
          loadingMoreThreads={loadingMoreThreads}
          reserveTitlebarSpace={!useWindowTopBar}
          onSelectThread={onSelectThread}
          onArchiveThread={onArchiveThread}
          onLoadMoreThreads={onLoadMoreThreads}
          onNewProject={onNewProject}
          onNewThread={onNewThread}
          onNewThreadInFolder={onNewThreadInFolder}
          onOpenPlugins={onOpenPlugins}
          onOpenSettings={() => onOpenSettings("general")}
        />
      </div>
    </div>
  );

  const sidebarResizeHandle = sidebarOpen ? (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize thread sidebar"
      tabIndex={0}
      className={`${resizeHandleClassName} shrink-0`}
      onPointerDown={handleSidebarResizePointerDown}
    />
  ) : null;

  const contentPanel = (
    <Panel
      id={contentPanelId}
      minSize={`${mainPanelMinWidth}px`}
      data-shell-toggle={shellLayoutAnimating ? "true" : undefined}
      className="min-h-0 min-w-0"
    >
      <section className="flex h-full min-w-0 flex-col">
        {isFullPageRoute ? (
          <>
            {!useWindowTopBar ? (
              <div className="drag-region flex h-(--desktop-header-height) shrink-0 items-center gap-3 border-b border-border px-4">
                <button
                  type="button"
                  aria-label="Toggle sidebar"
                  className={`no-drag grid size-7 place-items-center rounded-md hover:bg-accent/60 ${!sidebarOpen ? "ml-16" : ""}`}
                  onClick={onToggleSidebar}
                >
                  <PanelLeft className="size-4" />
                </button>
                <span className="text-base font-medium capitalize">{fullPageTitle}</span>
              </div>
            ) : null}
            <div className="min-h-0 flex-1 overflow-hidden">
              <RoderAgentThreadContext value={roderAgentId !== null}>
                <Outlet />
              </RoderAgentThreadContext>
            </div>
          </>
        ) : (
          <>
            {!useWindowTopBar && (
              <TopBar
                reviewChanges={reviewChangesAction}
                subagentsSummary={subagentsAction}
                thread={activeThread}
                goal={activeThreadGoal}
                threads={threadOptions}
                folders={folderOptions}
                activeFolderPath={activeWorkspaceCwd}
                remoteWorkspace={activeRemoteWorkspace}
                status={status}
                workspacePanelOpen={workspacePanelOpen}
                workspacePanelToggleVisible={false}
                extensionSidebarVisible={extensionSidebarVisible}
                sidebarOpen={sidebarOpen}
                placement="content"
                onNewProject={onNewProject}
                onNewThread={onNewThread}
                onOpenBrowserPreview={onOpenBrowserPreview}
                onOpenSettings={() => onOpenSettings("general")}
                onRestart={onRestart}
                onToggleSidebar={onToggleSidebar}
                onSelectFolder={onSelectFolder}
                onSelectThread={onSelectThread}
                onToggleWorkspacePanelShell={onToggleWorkspacePanelShell}
              />
            )}
            <div className="flex min-h-0 flex-1 flex-col">
              <Outlet />
            </div>
          </>
        )}
      </section>
    </Panel>
  );

  const workspacePanel = (
    <Panel
      id={workspacePanelId}
      panelRef={workspacePanelRef}
      collapsible
      collapsedSize="0px"
      defaultSize={workspacePanelVisible ? `${workspacePanelMaxOpenWidth}px` : "0px"}
      minSize={`${toolPanelWidthBounds.min}px`}
      maxSize={`${toolPanelWidthBounds.max}px`}
      groupResizeBehavior="preserve-pixel-size"
      onResize={handleWorkspacePanelResize}
      data-shell-toggle={shellLayoutAnimating ? "true" : undefined}
      className="min-h-0 min-w-0"
    >
      <RightWorkspacePanelShell
        threadId={activeThreadId}
        onSelectThread={onSelectThread}
        open={workspacePanelVisible}
        tabs={panelTabs}
        activePanel={activePanel}
        entries={panelEntries}
        freezeLayout={!isFullPageRoute && shellLayoutAnimating}
        layoutWidth={shellAnimationState.frozenWorkspacePanelWidth ?? measuredWorkspacePanelWidth}
        onAddPanel={onOpenWorkspacePanel}
        onClosePanel={onCloseWorkspacePanel}
        onSelectPanel={onSelectWorkspacePanel}
        renderPanel={(entry, state) =>
          renderRightWorkspacePanel(entry.id, {
            active: state.active,
            roderAgentId,
            appServerMethods: status.appServerMethods ?? [],
            activeThreadId,
            activeWorkspaceCwd,
            activeWorkspaceRef,
            activeWorkspaceRoots,
            activeRemoteWorkspace,
            hunkSummary,
            reviewPath,
            reviewScope,
            reviewTurnId,
            selectedExtensionId,
            selectedExtensionPanelId,
            fileSearchSelectionIntent,
            nativeOverlayOcclusion: state.nativeOverlayOcclusion,
            width: measuredWorkspacePanelWidth,
            onAttachToComposer,
            onReviewPathChange,
            onReviewScopeChange,
            onSendPrompt,
            onSelectedExtensionPanelChange,
          })
        }
      />
    </Panel>
  );

  const workspacePanelToggle = !isFullPageRoute && !useWindowTopBar && workspacePanelToggleVisible && (
    <WorkspacePanelToggleButton
      open={workspacePanelOpen}
      className={`fixed top-[11px] z-[100] size-7 rounded-full pointer-events-auto [&_svg]:size-4 ${
        extensionSidebarVisible ? "right-14" : "right-2"
      }`}
      onToggle={onToggleWorkspacePanelShell}
    />
  );

  const appChromeGroup = (
    <Group
      key={layoutId}
      id={layoutId}
      orientation="horizontal"
      defaultLayout={defaultLayout}
      groupRef={appChromeGroupRef}
      elementRef={setAppChromeGroupElement}
      onLayoutChanged={handleLayoutChanged}
      resizeTargetMinimumSize={{ coarse: 28, fine: 12 }}
      className="min-h-0 min-w-0 flex-1"
    >
      {contentPanel}
      {workspacePanelVisible && (
        <Separator id="workspace-panel-resize" aria-label="Resize workspace panel" className={resizeHandleClassName} />
      )}
      {workspacePanel}
    </Group>
  );

  const extensionActivityRail = !isFullPageRoute && (
    <ExtensionActivityRail
      active={activePanel === "extensions"}
      activeExtensionId={selectedExtensionId}
      onSelectExtension={onSelectExtension}
      onOpenSettings={() => onOpenSettings("extensions")}
    />
  );

  const projectDialog = (
    <ProjectConfigDialog
      open={projectConfigOpen}
      defaultPath={activeWorkspaceCwd || status.cwd}
      initialFolders={projectInitialFolders}
      creating={projectCreating}
      error={projectCreationError}
      projectCreated={projectCreated}
      onOpenChange={onProjectConfigOpenChange}
      onCreateProject={onCreateProject}
    />
  );

  const projectPickerDialog = (
    <ProjectPickerDialog
      open={projectPickerOpen}
      initialPath={projectPickerInitialPath}
      onOpenChange={onProjectPickerOpenChange}
      onPick={onPickProjectFolder}
    />
  );

  const fileSearchDialog = (
    <FileSearchDialog
      open={fileSearchOpen}
      workspaceId={activeWorkspaceRef.workspaceId}
      roots={activeWorkspaceRoots}
      filesystemAvailable={
        isRemoteWorkspaceId(activeWorkspaceRef.workspaceId) ||
        filePanelWorkspaceFilesAvailable(status.appServerMethods ?? [])
      }
      onOpenChange={onFileSearchOpenChange}
      onSelect={onFileSearchSelect}
    />
  );

  const commandPaletteDialog = (
    <CommandPaletteDialog
      open={commandPaletteOpen}
      onOpenChange={onCommandPaletteOpenChange}
      activeThreadId={activeThreadId}
      threads={threads}
      sidebarOpen={sidebarOpen}
      workspacePanelOpen={workspacePanelOpen}
      onNewThread={onNewThread}
      onNewProject={onNewProject}
      onOpenFileSearch={() => onFileSearchOpenChange(true)}
      onToggleSidebar={onToggleSidebar}
      onToggleWorkspacePanel={onToggleWorkspacePanelShell}
      onCompactContext={onCompactContext}
      onOpenWorkspacePanel={onOpenWorkspacePanel}
      onNavigateRoute={onNavigateRoute}
      onSelectThread={onSelectThread}
      onOpenSettings={onOpenSettings}
    />
  );

  if (!useWindowTopBar) {
    return (
      <LinkOpenerProvider openInSideBrowser={onOpenBrowserPreview}>
        {projectPickerDialog}
        {projectDialog}
        {fileSearchDialog}
        {commandPaletteDialog}
        <div className="relative flex h-screen w-screen overflow-hidden bg-background">
          {sidebarRegion}
          {sidebarResizeHandle}
          {appChromeGroup}
          {extensionActivityRail}
          {workspacePanelToggle}
        </div>
      </LinkOpenerProvider>
    );
  }

  return (
    <LinkOpenerProvider openInSideBrowser={onOpenBrowserPreview}>
      {projectPickerDialog}
      {projectDialog}
      {fileSearchDialog}
      {commandPaletteDialog}
      <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-background">
        <TopBar
          pageTitle={isFullPageRoute ? fullPageTitle : null}
          reviewChanges={isFullPageRoute ? undefined : reviewChangesAction}
          subagentsSummary={isFullPageRoute ? undefined : subagentsAction}
          thread={activeThread}
          goal={activeThreadGoal}
          threads={threadOptions}
          folders={folderOptions}
          activeFolderPath={activeWorkspaceCwd}
          remoteWorkspace={activeRemoteWorkspace}
          status={status}
          workspacePanelOpen={workspacePanelOpen}
          workspacePanelToggleVisible={!isFullPageRoute && workspacePanelToggleVisible}
          extensionSidebarVisible={extensionSidebarVisible}
          sidebarOpen={sidebarOpen}
          placement="window"
          onNewProject={onNewProject}
          onNewThread={onNewThread}
          onOpenBrowserPreview={onOpenBrowserPreview}
          onOpenCommandPalette={() => onCommandPaletteOpenChange(true)}
          onOpenFileSearch={() => onFileSearchOpenChange(true)}
          onOpenSettings={() => onOpenSettings("general")}
          onRestart={onRestart}
          onToggleSidebar={onToggleSidebar}
          onSelectFolder={onSelectFolder}
          onSelectThread={onSelectThread}
          onToggleWorkspacePanelShell={onToggleWorkspacePanelShell}
        />
        <div className="flex min-h-0 flex-1">
          {sidebarRegion}
          {sidebarResizeHandle}
          {appChromeGroup}
          {extensionActivityRail}
        </div>
      </div>
    </LinkOpenerProvider>
  );
}

function readStoredSidebarPanelWidth(fallbackWidth: number): number {
  if (typeof window === "undefined") {
    return fallbackWidth;
  }

  try {
    const storedWidth = window.localStorage.getItem(sidebarPanelWidthStorageKey);
    if (!storedWidth) {
      return fallbackWidth;
    }
    return clampSidebarWidth(Number.parseInt(storedWidth, 10));
  } catch {
    return fallbackWidth;
  }
}

function writeStoredSidebarPanelWidth(width: number): void {
  try {
    window.localStorage.setItem(sidebarPanelWidthStorageKey, String(width));
  } catch {
    // Layout persistence is best-effort chrome state.
  }
}
