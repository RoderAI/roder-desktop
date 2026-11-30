import { useMatch, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQueryStates, type SetValues } from "nuqs";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AppShellContextValue } from "@/components/app-shell-context";
import type { AppShellLayoutProps } from "@/components/app-shell-layout";
import type { CommandPaletteRouteTarget } from "@/components/command-palette-dialog";
import { cachePendingOpenFilePanelEvent, resolveWorkspaceFilePath } from "@/components/file-panel";
import { useExtensionThemes } from "@/hooks/use-extension-themes";
import { activeThreadMessagesSnapshot, useRoderAgent } from "@/hooks/use-roder-agent";
import { useThreadHunkSummary } from "@/hooks/use-thread-hunk-summary";
import { loadedTurnIdsKey } from "@/lib/thread-hunk-loading";
import { matchesShortcut } from "@/lib/platform-shortcuts";
import { finishedFolderTurnSummaries, finishedReviewTurnKey } from "@/lib/review-changes";
import type { FilePanelIndexedPath, FilePanelSelectionIntent } from "@/lib/file-panel";
import { mergedCommandDescriptors } from "@/lib/native-commands";
import type { NativeCommandOutput } from "@/lib/native-command-formatters";
import { runNativeCommandInvocation, type LocalTranscriptOffset } from "@/lib/native-command-router";
import { roderIpc } from "@/lib/roder-ipc";
import { roderAgentsIpc } from "@/lib/roder-agents-ipc";
import {
  createProjectRoderAgent,
  type ProjectRoderAgentConfig,
  type CreatedProjectThread,
} from "@/lib/project-roder-agent";
import { useRoderStore } from "@/stores/roder-store";
import { commandInvocation, slashCommandLikeText, type CommandInvocation } from "@/lib/roder-commands";
import { useThemeApplication } from "@/hooks/use-theme-application";
import {
  activeWorkspaceContextForRoute,
  archiveRouteAfterThreadRemoval,
  defaultPluginsRoute,
  fullPageRouteForPathname,
  isNewRoutePath,
  isPluginsRoutePath,
  stageNewThreadAfterNavigation,
} from "@/lib/route-selection";
import { isThreadRunning } from "@/lib/roder-thread";
import {
  closeWorkspacePanelShell,
  closeWorkspacePanelTab,
  mergeRouteSearchUpdate,
  normalizeWorkspacePanelState,
  openWorkspacePanelTab,
  routeSearchParsers,
  selectWorkspacePanelTab,
  workspacePanelForThreadSelection,
  type RouteReviewScope,
  type RouteSearchState,
  type RouteWorkspacePanel,
  type WorkspacePanelState,
} from "@/lib/route-search";
import { chooseProjectFolder, initialProjectPickerPath } from "@/lib/project-picker";
import { selectThreadSwarmSnapshot } from "@/lib/swarm-selectors";
import { buildFolderOptions, buildThreadOptions, latestThreadInFolder } from "@/lib/workspace-thread-options";
import { useCloudMachinesStore } from "@/stores/cloud-machines-store";
import { useCommandsStore } from "@/stores/commands-store";
import { composerDraftKey, useComposerDraftsStore } from "@/stores/composer-drafts-store";
import type { DesktopAttachment, SubagentTraceView } from "@/types/roder";
import type { SwarmProgressState, SwarmSnapshot } from "@/types/swarm";

const emptySubagentTraces: SubagentTraceView[] = [];
const emptySwarmProgress: SwarmProgressState[] = [];
const emptyComposerAttachments: DesktopAttachment[] = [];
const DEFAULT_WORKSPACE_PANEL_TABS: RouteWorkspacePanel[] = ["files"];

export const RODER_OPEN_FILE_PANEL_EVENT = "roder:open-file-panel";

export type OpenFilePanelEventDetail = {
  path: string;
  line?: number;
  endLine?: number;
};

export type LastWorkspacePanelTabs = {
  panelTabs: RouteWorkspacePanel[];
  panelActive: RouteWorkspacePanel | null;
};

export function registerOpenFilePanelListener(
  target: Pick<EventTarget, "addEventListener" | "removeEventListener">,
  onOpenFilePanel: (detail: OpenFilePanelEventDetail) => void,
): () => void {
  function handleOpenFilePanel(event: Event): void {
    const detail = (event as CustomEvent<OpenFilePanelEventDetail | undefined>).detail;
    if (!detail || typeof detail.path !== "string" || !detail.path.trim()) {
      return;
    }
    onOpenFilePanel(detail);
  }
  target.addEventListener(RODER_OPEN_FILE_PANEL_EVENT, handleOpenFilePanel);
  return () => target.removeEventListener(RODER_OPEN_FILE_PANEL_EVENT, handleOpenFilePanel);
}

export function resolveWorkspacePanelToggle(
  current: Pick<RouteSearchState, "panelTabs" | "panelActive" | "panelOpen">,
  lastUsed?: LastWorkspacePanelTabs | null,
): WorkspacePanelState {
  if (current.panelOpen) {
    return normalizeWorkspacePanelState(current.panelTabs, current.panelActive, false);
  }
  const currentNormalized = normalizeWorkspacePanelState(current.panelTabs, current.panelActive, true);
  if (currentNormalized.panelTabs.length > 0) {
    return currentNormalized;
  }
  const candidateTabs = (lastUsed?.panelTabs ?? []).filter((tab) => tab !== "roderAgent");
  const seededTabs = candidateTabs.length > 0 ? candidateTabs : DEFAULT_WORKSPACE_PANEL_TABS;
  const seededActive =
    lastUsed?.panelActive && seededTabs.includes(lastUsed.panelActive) ? lastUsed.panelActive : seededTabs[0];
  return normalizeWorkspacePanelState(seededTabs, seededActive, true);
}

type AppShellController = {
  appShellContext: AppShellContextValue;
  layoutProps: AppShellLayoutProps;
};

export function useAppShellController(): AppShellController {
  const agent = useRoderAgent();
  const {
    activeThreadId,
    appearance,
    archiveThread: archiveAgentThread,
    models,
    newProject: createProjectThread,
    restart,
    runCommandInvocation,
    selectedWorkspaceCwd,
    selectThread: selectAgentThread,
    sendPrompt: sendAgentPrompt,
    setSelectedModel,
    setSelectedWorkspaceCwd,
    stageNewThread: stageAgentNewThread,
    status,
    threads,
  } = agent;
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [routeSearch, setRawRouteSearch] = useQueryStates(routeSearchParsers);
  const setRouteSearch = useCallback<SetValues<typeof routeSearchParsers>>(
    (update, options) => setRawRouteSearch((current) => mergeRouteSearchUpdate(current, update), options),
    [setRawRouteSearch],
  );
  const threadRouteMatch = useMatch({ from: "/threads/$threadId", shouldThrow: false });
  useExtensionThemes();
  useThemeApplication(appearance);
  const [followSignal, setFollowSignal] = useState(0);
  const [canScrollTranscriptToBottom, setCanScrollTranscriptToBottom] = useState(false);
  const [composerFocusSignal, setComposerFocusSignal] = useState(0);
  const [nativeModelPickerOpen, setNativeModelPickerOpen] = useState(false);
  const [nativeCommandOutput, setNativeCommandOutput] = useState<NativeCommandOutput | null>(null);
  const [localTranscriptOffset, setLocalTranscriptOffset] = useState<LocalTranscriptOffset | null>(null);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [projectPickerInitialPath, setProjectPickerInitialPath] = useState("");
  const [projectConfigOpen, setProjectConfigOpen] = useState(false);
  const [projectInitialFolders, setProjectInitialFolders] = useState<string[]>([]);
  const [projectCreating, setProjectCreating] = useState(false);
  const [projectCreationError, setProjectCreationError] = useState<string | null>(null);
  const [createdProjectThread, setCreatedProjectThread] = useState<CreatedProjectThread | null>(null);
  const [fileSearchOpen, setFileSearchOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [fileSearchSelectionIntent, setFileSearchSelectionIntent] = useState<FilePanelSelectionIntent | null>(null);
  const activePanel = routeSearch.panelActive;
  const panelTabs = routeSearch.panelTabs;
  const workspacePanelOpen = routeSearch.panelOpen;
  const selectedExtensionId = routeSearch.extension || null;
  const sidebarOpen = routeSearch.sidebar;
  const isPluginsRoute = isPluginsRoutePath(pathname);
  const isNewRoute = isNewRoutePath(pathname);
  const routeThreadId = threadRouteMatch?.params.threadId ?? "";
  const threadPanelStates = useRef(new Map<string, Pick<WorkspacePanelState, "panelTabs" | "panelActive">>());
  const lastUsedPanelTabsRef = useRef<LastWorkspacePanelTabs | null>(null);
  useEffect(() => {
    const { panelTabs: tabs, panelActive } = normalizeWorkspacePanelState(panelTabs, activePanel);
    if (routeThreadId) {
      threadPanelStates.current.set(routeThreadId, { panelTabs: tabs, panelActive });
    }
    const reusableTabs: RouteWorkspacePanel[] = tabs.filter((tab) => tab !== "roderAgent");
    if (reusableTabs.length > 0) {
      lastUsedPanelTabsRef.current = {
        panelTabs: reusableTabs,
        panelActive: panelActive && reusableTabs.includes(panelActive) ? panelActive : reusableTabs[0],
      };
    }
  }, [routeThreadId, panelTabs, activePanel]);
  const routeActiveThreadId = routeThreadId || (isNewRoute ? "" : activeThreadId);
  const activeThread = threads.find((thread) => thread.id === routeActiveThreadId);
  const activeThreadBusy = isThreadRunning(activeThread);
  const cloudMachines = useCloudMachinesStore((state) => state.machines);
  const selectedCloudMachineId = useCloudMachinesStore((state) => state.selectedMachineId);
  const selectCloudMachine = useCloudMachinesStore((state) => state.select);
  const activeWorkspaceContext = useMemo(
    () =>
      activeWorkspaceContextForRoute({
        isNewRoute,
        routeThread: activeThread,
        selectedWorkspaceCwd,
        selectedWorkspaceId: agent.selectedWorkspaceId,
        selectedRootId: agent.selectedRootId,
        statusCwd: status.cwd,
        workspaces: agent.workspaces,
        cloudMachines,
        selectedCloudMachineId,
      }),
    [
      activeThread,
      agent.selectedRootId,
      agent.selectedWorkspaceId,
      agent.workspaces,
      cloudMachines,
      isNewRoute,
      selectedCloudMachineId,
      selectedWorkspaceCwd,
      status.cwd,
    ],
  );
  const activeWorkspaceCwd = activeWorkspaceContext.cwd;
  const activeWorkspaceRef = activeWorkspaceContext.ref;
  const activeWorkspaceRoots = activeWorkspaceContext.roots;
  const activeRemoteWorkspace = activeWorkspaceContext.remote;
  const activeDraftKey = composerDraftKey(routeActiveThreadId, activeWorkspaceCwd);
  const activeDraftKeyRef = useRef(activeDraftKey);
  useLayoutEffect(() => {
    activeDraftKeyRef.current = activeDraftKey;
  }, [activeDraftKey]);
  const composerAttachments = useComposerDraftsStore(
    (state) => state.drafts[activeDraftKey]?.attachments ?? emptyComposerAttachments,
  );
  const setComposerAttachments = useCallback((attachments: DesktopAttachment[]) => {
    useComposerDraftsStore.getState().setAttachments(activeDraftKeyRef.current, attachments);
  }, []);
  const threadDetailsById = useRoderStore((state) => state.threadDetails);
  const threadDetails = threadDetailsById[routeActiveThreadId];
  const loadedTurnsKey = loadedTurnIdsKey(threadDetails?.turns);
  const loadedTurnIds = JSON.parse(loadedTurnsKey) as string[];
  const hunkSummary = useThreadHunkSummary(
    routeActiveThreadId,
    agent.hunkRevision,
    workspacePanelOpen && activePanel === "review" && routeSearch.reviewScope === "thread"
      ? undefined
      : workspacePanelOpen && activePanel === "review" && routeSearch.reviewScope === "turn" && routeSearch.reviewTurnId
        ? [...loadedTurnIds, routeSearch.reviewTurnId]
        : loadedTurnIds,
  );
  const reviewThread = threadDetails ?? activeThread;
  const reviewWorkspace = agent.workspaces.find((workspace) => workspace.id === reviewThread?.workspaceId);
  const reviewRoot = reviewWorkspace?.roots.find(
    (root) => root.id === (reviewThread?.rootId ?? reviewWorkspace.defaultRootId),
  );
  const finishedTurnIds = finishedReviewTurnKey(reviewThread?.turns).split("\0");
  const reviewSummaries = finishedFolderTurnSummaries(
    hunkSummary.turnChangeSummaries,
    new Set(finishedTurnIds),
    reviewThread?.status.activeTurnId ?? "",
    reviewThread?.cwd ?? "",
    reviewRoot?.path ?? "",
  );
  const latestReviewTurnId = finishedTurnIds.findLast((turnId) => reviewSummaries[turnId]);
  const latestReviewChanges = latestReviewTurnId
    ? { turnId: latestReviewTurnId, summary: reviewSummaries[latestReviewTurnId] }
    : undefined;
  const nativeSubagentTraces = useRoderStore(
    (state) => state.subagentTracesByThread[routeActiveThreadId] ?? emptySubagentTraces,
  );
  const swarmTeamsById = useRoderStore((state) => state.swarmTeamsById);
  const swarmTeamIdsByThread = useRoderStore((state) => state.swarmTeamIdsByThread);
  const swarmMailboxByTeamId = useRoderStore((state) => state.swarmMailboxByTeamId);
  const swarmProgress = useRoderStore(
    (state) => state.swarmProgressByThread[routeActiveThreadId] ?? emptySwarmProgress,
  );
  const swarmSnapshot = routeActiveThreadId
    ? selectThreadSwarmSnapshot({
        threadId: routeActiveThreadId,
        thread: reviewThread,
        childThreadsById: threadDetailsById,
        nativeTraces: nativeSubagentTraces,
        swarmTeamsById,
        swarmTeamIdsByThread,
        swarmMailboxByTeamId,
        swarmProgress,
      })
    : null;
  const subagentsSummary = swarmSnapshot ? summarizeSwarmForTopBar(swarmSnapshot) : undefined;
  const folderOptions = useMemo(() => buildFolderOptions(threads, activeWorkspaceCwd), [activeWorkspaceCwd, threads]);
  const threadOptions = useMemo(() => buildThreadOptions(threads, activeWorkspaceCwd), [activeWorkspaceCwd, threads]);
  const followBottom = useCallback(() => setFollowSignal((value) => value + 1), []);
  const selectThread = useCallback(
    (threadId: string, kind?: "roder") => {
      const remembered = kind === "roder" ? threadPanelStates.current.get(threadId) : undefined;
      void navigate({
        to: "/threads/$threadId",
        params: { threadId },
        search:
          threadId === routeThreadId
            ? true
            : (previous) => ({ ...previous, ...workspacePanelForThreadSelection(previous, remembered) }),
      });
      void selectAgentThread(threadId, { pushHistory: false });
    },
    [navigate, routeThreadId, selectAgentThread],
  );
  const archiveThread = useCallback(
    (threadId: string) => {
      const target = archiveRouteAfterThreadRemoval({
        activeThreadId: routeActiveThreadId,
        archivedThreadId: threadId,
        threads,
      });
      if (target?.route === "thread") {
        void navigate({
          to: "/threads/$threadId",
          params: { threadId: target.threadId },
          replace: true,
          search: true,
        });
      } else if (target?.route === "new") {
        void navigate({ to: "/new", replace: true, search: true });
      }
      void archiveAgentThread(threadId);
    },
    [archiveAgentThread, navigate, routeActiveThreadId, threads],
  );
  const selectFolder = useCallback(
    (path: string) => {
      const latestThread = latestThreadInFolder(threads, path);

      setSelectedWorkspaceCwd(path);
      if (latestThread) {
        selectThread(latestThread.id);
        return;
      }
      void navigate({ to: "/new", search: true });
      void selectAgentThread("", { pushHistory: false });
    },
    [navigate, selectAgentThread, selectThread, setSelectedWorkspaceCwd, threads],
  );
  const newThread = useCallback(() => {
    followBottom();
    setComposerFocusSignal((value) => value + 1);
    void navigate({ to: "/new", search: true });
    void selectAgentThread("", { pushHistory: false });
  }, [followBottom, navigate, selectAgentThread]);
  const newThreadInFolder = useCallback(
    (path: string, cloudMachineId?: string) => {
      if (cloudMachineId !== undefined) {
        selectCloudMachine(cloudMachineId);
      }
      followBottom();
      setComposerFocusSignal((value) => value + 1);
      void stageNewThreadAfterNavigation(() => navigate({ to: "/new", search: true }), stageAgentNewThread, path);
    },
    [followBottom, navigate, selectCloudMachine, stageAgentNewThread],
  );
  const openBrowserPreview = useCallback(
    (url: string) => {
      void setRouteSearch((current) => openWorkspacePanelTab(current, "browser"), { history: "replace" });
      void window.roderDesktop.browserNavigate(url);
    },
    [setRouteSearch],
  );
  // Picking a folder creates a plain project (workspace + thread), not a persistent project Roder.
  const pickProjectFolder = useCallback(
    async (folder: string) => {
      setProjectPickerOpen(false);
      if (projectCreating) return;
      setProjectCreating(true);
      try {
        const created = await createProjectThread({ roots: [{ path: folder }], defaultRootPath: folder });
        if (created) {
          followBottom();
          setComposerFocusSignal((value) => value + 1);
          await navigate({ to: "/threads/$threadId", params: { threadId: created.threadId }, search: true });
        }
      } finally {
        setProjectCreating(false);
      }
    },
    [createProjectThread, followBottom, navigate, projectCreating],
  );
  const newProject = useCallback(() => {
    if (projectCreating) return;
    followBottom();
    void chooseProjectFolder({
      platform: window.roderDesktop.platform,
      activeCwd: activeWorkspaceCwd || selectedWorkspaceCwd || status.cwd,
      openNativeDialog: roderIpc.openWorkspaceFolder,
      openCustomPicker: (activeCwd) => {
        setProjectPickerInitialPath(initialProjectPickerPath(activeCwd, window.roderDesktop.homeDir));
        setProjectPickerOpen(true);
      },
      onPick: (folder) => void pickProjectFolder(folder),
    });
  }, [activeWorkspaceCwd, followBottom, pickProjectFolder, projectCreating, selectedWorkspaceCwd, status.cwd]);
  async function createConfiguredProject(params: ProjectRoderAgentConfig): Promise<void> {
    if (projectCreating) return;
    setProjectCreating(true);
    setProjectCreationError(null);
    try {
      const project = await createProjectRoderAgent(
        params,
        {
          createProject: createProjectThread,
          promote: roderAgentsIpc.promote,
          snapshot: useRoderStore.getState,
          onCreated: (project) => {
            setCreatedProjectThread(project);
            void navigate({ to: "/threads/$threadId", params: { threadId: project.threadId }, search: true });
          },
        },
        createdProjectThread,
      );
      await useRoderStore.getState().refreshThreadModel(project.threadId);
      followBottom();
      await navigate({ to: "/threads/$threadId", params: { threadId: project.threadId }, search: true });
      setProjectConfigOpen(false);
      setProjectInitialFolders([]);
      setCreatedProjectThread(null);
    } catch (cause) {
      setProjectCreationError(cause instanceof Error ? cause.message : String(cause));
    }
    setProjectCreating(false);
  }
  useEffect(() => {
    return window.roderDesktop.onAppCommand((appCommand) => {
      if (appCommand.command === "newProject") {
        newProject();
        return;
      }
      if (appCommand.command === "newThread") {
        newThread();
        return;
      }
      if (appCommand.command === "openSettings") {
        void navigate({ to: "/settings/$section", params: { section: "general" }, search: true });
        return;
      }
      if (appCommand.command === "openBrowser") {
        void setRouteSearch((current) => openWorkspacePanelTab(current, "browser"));
        return;
      }
      if (appCommand.command === "openFileSearch") {
        setFileSearchOpen(true);
        return;
      }
      if (appCommand.command === "openCommandPalette") {
        setCommandPaletteOpen((open) => !open);
      }
    });
  }, [navigate, newProject, newThread, setRouteSearch]);

  useEffect(() => {
    function handleGlobalKeyDown(event: KeyboardEvent): void {
      if (event.repeat || event.isComposing) {
        return;
      }
      if (matchesShortcut(event, "k", { mod: true })) {
        event.preventDefault();
        setCommandPaletteOpen((open) => !open);
        return;
      }
      if (matchesShortcut(event, "b", { mod: true })) {
        event.preventDefault();
        void setRouteSearch((current) => ({ sidebar: !current.sidebar }), { history: "replace" });
        return;
      }
      if (matchesShortcut(event, "b", { mod: true, shift: true })) {
        event.preventDefault();
        void setRouteSearch((current) => resolveWorkspacePanelToggle(current, lastUsedPanelTabsRef.current), {
          history: "replace",
        });
        return;
      }
      if (matchesShortcut(event, "e", { mod: true, shift: true })) {
        event.preventDefault();
        void setRouteSearch((current) => openWorkspacePanelTab(current, "files"), { history: "replace" });
        return;
      }
      if (matchesShortcut(event, "g", { mod: true, shift: true })) {
        event.preventDefault();
        void setRouteSearch((current) => openWorkspacePanelTab(current, "review"), { history: "replace" });
        return;
      }
      if (matchesShortcut(event, "j", { mod: true })) {
        event.preventDefault();
        void setRouteSearch((current) => openWorkspacePanelTab(current, "terminal"), { history: "replace" });
        return;
      }
      if (matchesShortcut(event, "s", { mod: true, shift: true })) {
        event.preventDefault();
        void setRouteSearch((current) => openWorkspacePanelTab(current, "subagents"), { history: "replace" });
      }
    }
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [setRouteSearch]);
  const attachToComposer = useCallback(
    (attachment: DesktopAttachment) => {
      const draftKey = activeDraftKeyRef.current;
      const store = useComposerDraftsStore.getState();
      const existing = store.getDraft(draftKey)?.attachments ?? [];
      if (!existing.some((item) => item.path === attachment.path)) {
        store.setAttachments(draftKey, [...existing, attachment]);
      }
      setComposerFocusSignal((value) => value + 1);
      followBottom();
    },
    [followBottom],
  );
  // Reset per-thread command UI when the thread changes (adjusted during render, not in an effect).
  const [commandUiThreadId, setCommandUiThreadId] = useState(routeActiveThreadId);
  if (commandUiThreadId !== routeActiveThreadId) {
    setCommandUiThreadId(routeActiveThreadId);
    setNativeCommandOutput(null);
    setNativeModelPickerOpen(false);
  }

  const hideNativeModelPicker = useCallback(() => {
    setNativeModelPickerOpen(false);
  }, []);

  const closeNativeModelPicker = useCallback(() => {
    setNativeModelPickerOpen(false);
    setComposerFocusSignal((value) => value + 1);
  }, []);

  const selectNativeCommandModel = useCallback(
    (modelId: string, modelProvider?: string) => {
      void setSelectedModel(modelId, modelProvider);
      setNativeModelPickerOpen(false);
      setNativeCommandOutput(null);
      setComposerFocusSignal((value) => value + 1);
    },
    [setSelectedModel],
  );

  const runNativeCommand = useCallback(
    async (invocation: CommandInvocation): Promise<boolean> => {
      return runNativeCommandInvocation({
        actions: {
          closeModelPicker: hideNativeModelPicker,
          openModelPicker: () => setNativeModelPickerOpen(true),
          sendPrompt: sendAgentPrompt,
          setCommandOutput: setNativeCommandOutput,
          setLocalTranscriptOffset,
          setSelectedModel,
        },
        invocation,
        ipc: roderIpc,
        state: {
          activeThreadBusy,
          activeThreadId: routeActiveThreadId,
          // Read lazily so the app shell doesn't re-render on every streaming delta.
          messages: activeThreadMessagesSnapshot(),
          models,
        },
      });
    },
    [activeThreadBusy, hideNativeModelPicker, models, routeActiveThreadId, sendAgentPrompt, setSelectedModel],
  );

  const runCommandOrNativeInvocation = useCallback(
    async (invocation: CommandInvocation): Promise<void> => {
      if (await runNativeCommand(invocation)) {
        return;
      }
      await runCommandInvocation(invocation);
    },
    [runCommandInvocation, runNativeCommand],
  );

  // These send handlers are part of the memoized app-shell context value, so keep their identity stable.
  const sendPrompt = useCallback(
    async (prompt: string, attachments: DesktopAttachment[]) => {
      followBottom();
      let commands = mergedCommandDescriptors(useCommandsStore.getState().commands);
      if (attachments.length === 0 && slashCommandLikeText(prompt) && !useCommandsStore.getState().loaded) {
        await useCommandsStore.getState().load();
        commands = mergedCommandDescriptors(useCommandsStore.getState().commands);
      }
      const invocation = attachments.length === 0 ? commandInvocation(prompt, commands) : null;
      if (invocation) {
        await runCommandOrNativeInvocation(invocation);
        return;
      }
      await sendAgentPrompt(prompt, attachments);
    },
    [followBottom, runCommandOrNativeInvocation, sendAgentPrompt],
  );
  const sendCommandInvocation = useCallback(
    async (invocation: CommandInvocation) => {
      followBottom();
      await runCommandOrNativeInvocation(invocation);
    },
    [followBottom, runCommandOrNativeInvocation],
  );
  const steerPrompt = useCallback(
    async (prompt: string, attachments: DesktopAttachment[]) => {
      followBottom();
      await agent.steerPrompt(prompt, attachments);
    },
    [agent, followBottom],
  );
  const selectExtensionFromRail = useCallback(
    (extensionId: string) => {
      void setRouteSearch((current) => ({ ...openWorkspacePanelTab(current, "extensions"), extension: extensionId }), {
        history: "replace",
      });
    },
    [setRouteSearch],
  );
  const selectWorkspacePanel = useCallback(
    (panel: RouteWorkspacePanel) => {
      void setRouteSearch((current) => selectWorkspacePanelTab(current, panel), { history: "replace" });
    },
    [setRouteSearch],
  );
  const openWorkspacePanel = useCallback(
    (panel: RouteWorkspacePanel) => {
      void setRouteSearch((current) => openWorkspacePanelTab(current, panel), { history: "replace" });
    },
    [setRouteSearch],
  );
  const selectFileSearchPath = useCallback(
    (indexedPath: FilePanelIndexedPath) => {
      setFileSearchSelectionIntent((current) => ({
        id: (current?.id ?? 0) + 1,
        workspaceId: activeWorkspaceRef.workspaceId,
        indexedPath,
      }));
      void setRouteSearch((current) => openWorkspacePanelTab(current, "files"), { history: "replace" });
    },
    [activeWorkspaceRef.workspaceId, setRouteSearch],
  );

  const handleOpenFilePanelEvent = useEffectEvent((detail: OpenFilePanelEventDetail) => {
    cachePendingOpenFilePanelEvent(detail);
    const resolved = resolveWorkspaceFilePath(detail.path, activeWorkspaceRoots);
    if (resolved) {
      setFileSearchSelectionIntent((current) => ({
        id: (current?.id ?? 0) + 1,
        workspaceId: activeWorkspaceRef.workspaceId,
        indexedPath: resolved,
        ...(detail.line !== undefined ? { line: detail.line } : {}),
        ...(detail.endLine !== undefined ? { endLine: detail.endLine } : {}),
      }));
    }
    void setRouteSearch((current) => openWorkspacePanelTab(current, "files"), { history: "replace" });
  });

  useEffect(() => registerOpenFilePanelListener(window, handleOpenFilePanelEvent), []);

  useEffect(() => {
    return roderIpc.onNotification((notification) => {
      if (!isDesignCanvasNotification(notification.method)) {
        return;
      }
      void setRouteSearch((current) => openWorkspacePanelTab(current, "design"), { history: "replace" });
    });
  }, [setRouteSearch]);
  const toggleWorkspacePanelShellOnly = useCallback(() => {
    void setRouteSearch((current) => resolveWorkspacePanelToggle(current, lastUsedPanelTabsRef.current), {
      history: "replace",
    });
  }, [setRouteSearch]);
  const closeWorkspacePanelShellOnly = useCallback(() => {
    void setRouteSearch(closeWorkspacePanelShell(), { history: "replace" });
  }, [setRouteSearch]);
  const closeWorkspacePanel = useCallback(
    (panel: RouteWorkspacePanel) => {
      void setRouteSearch((current) => closeWorkspacePanelTab(current, panel), { history: "replace" });
    },
    [setRouteSearch],
  );
  const openReview = useCallback(
    (scope: RouteReviewScope, turnId = "") => {
      const retainedTurnId = turnId || routeSearch.reviewTurnId || hunkSummary.latestTurnId;
      void setRouteSearch(
        (current) => ({
          ...openWorkspacePanelTab(current, "review"),
          reviewScope: scope,
          reviewTurnId: retainedTurnId,
          reviewPath: "",
        }),
        { history: "replace" },
      );
    },
    [hunkSummary.latestTurnId, routeSearch.reviewTurnId, setRouteSearch],
  );
  const changeReviewScope = useCallback(
    (scope: RouteReviewScope, turnId = "") => {
      openReview(scope, turnId);
    },
    [openReview],
  );
  useEffect(() => {
    if (
      activePanel === "review" &&
      routeSearch.reviewScope === "turn" &&
      !routeSearch.reviewTurnId &&
      hunkSummary.latestTurnId
    ) {
      void setRouteSearch({ reviewTurnId: hunkSummary.latestTurnId }, { history: "replace" });
    }
  }, [activePanel, hunkSummary.latestTurnId, routeSearch.reviewScope, routeSearch.reviewTurnId, setRouteSearch]);
  const openPlugins = useCallback(() => {
    void navigate({ to: defaultPluginsRoute(), search: true });
  }, [navigate]);
  const navigatePaletteRoute = useCallback(
    (to: CommandPaletteRouteTarget) => {
      void navigate({ to, search: true });
    },
    [navigate],
  );
  const compactActiveContext = useCallback(() => {
    if (!routeActiveThreadId) {
      return;
    }
    const latestTurnId = activeThread?.turns?.at(-1)?.id ?? "manual";
    void window.roderDesktop
      .request("thread/compact", { threadId: routeActiveThreadId, turnId: latestTurnId })
      .catch(() => undefined);
  }, [activeThread?.turns, routeActiveThreadId]);
  const openSettings = useCallback(
    (section: string) => {
      void navigate({ to: "/settings/$section", params: { section }, search: true });
    },
    [navigate],
  );
  const appShellContext = useMemo(
    () => ({
      agent,
      activeThread,
      activeThreadBusy,
      activeWorkspaceCwd,
      activeWorkspaceRef,
      canScrollTranscriptToBottom,
      composerAttachments,
      composerFocusSignal,
      nativeModelPickerOpen,
      nativeCommandOutput,
      folderOptions,
      followSignal,
      hunkSummary,
      routeSearch,
      selectedExtensionId,
      setCanScrollTranscriptToBottom,
      setComposerAttachments,
      setRouteSearch,
      localTranscriptOffset,
      threadOptions,
      attachToComposer,
      closeNativeModelPicker,
      followBottom,
      newProject,
      newThreadInFolder,
      openReview,
      selectNativeCommandModel,
      sendCommandInvocation,
      sendPrompt,
      steerPrompt,
    }),
    [
      activeThread,
      activeThreadBusy,
      activeWorkspaceCwd,
      activeWorkspaceRef,
      agent,
      attachToComposer,
      canScrollTranscriptToBottom,
      composerAttachments,
      composerFocusSignal,
      nativeModelPickerOpen,
      nativeCommandOutput,
      folderOptions,
      followBottom,
      followSignal,
      newProject,
      newThreadInFolder,
      hunkSummary,
      openReview,
      routeSearch,
      selectedExtensionId,
      sendCommandInvocation,
      sendPrompt,
      setComposerAttachments,
      steerPrompt,
      setRouteSearch,
      localTranscriptOffset,
      threadOptions,
      closeNativeModelPicker,
      selectNativeCommandModel,
    ],
  );

  return {
    appShellContext,
    layoutProps: {
      latestReviewChanges,
      subagentsSummary,
      activeThread,
      activeThreadId: routeActiveThreadId,
      activeThreadGoal: agent.activeThreadGoal,
      activePanel,
      activeWorkspaceCwd,
      activeWorkspaceRef,
      activeWorkspaceRoots,
      activeRemoteWorkspace,
      folderOptions,
      isPluginsRoute,
      fullPageRoute: fullPageRouteForPathname(pathname),
      hunkSummary,
      hasMoreThreads: agent.hasMoreThreads,
      loadingMoreThreads: agent.loadingMoreThreads,
      reviewPath: routeSearch.reviewPath,
      reviewScope: routeSearch.reviewScope,
      reviewTurnId: routeSearch.reviewTurnId,
      panelTabs: routeSearch.panelTabs,
      commandPaletteOpen,
      fileSearchOpen,
      fileSearchSelectionIntent,
      selectedExtensionId,
      selectedExtensionPanelId: routeSearch.extensionPanel || null,
      initialWorkspacePanelWidth: routeSearch.rightWidth,
      sidebarOpen,
      status,
      threadOptions,
      threads,
      workspacePanelOpen,
      projectPickerOpen,
      projectPickerInitialPath,
      projectConfigOpen,
      projectCreating,
      projectCreationError,
      projectCreated: createdProjectThread !== null,
      projectInitialFolders,
      onArchiveThread: archiveThread,
      onLoadMoreThreads: agent.loadMoreThreads,
      onAttachToComposer: attachToComposer,
      onCreateProject: createConfiguredProject,
      onCommandPaletteOpenChange: setCommandPaletteOpen,
      onCompactContext: compactActiveContext,
      onFileSearchOpenChange: setFileSearchOpen,
      onFileSearchSelect: selectFileSearchPath,
      onNavigateRoute: navigatePaletteRoute,
      onProjectConfigOpenChange: setProjectConfigOpen,
      onProjectPickerOpenChange: setProjectPickerOpen,
      onPickProjectFolder: (folder) => void pickProjectFolder(folder),
      onNewProject: newProject,
      onNewThread: newThread,
      onNewThreadInFolder: newThreadInFolder,
      onOpenBrowserPreview: openBrowserPreview,
      onOpenPlugins: openPlugins,
      onOpenWorkspacePanel: openWorkspacePanel,
      onToggleWorkspacePanelShell: toggleWorkspacePanelShellOnly,
      onCloseWorkspacePanel: closeWorkspacePanel,
      onCloseWorkspacePanelShell: closeWorkspacePanelShellOnly,
      onOpenSettings: openSettings,
      onRestart: () => void restart(),
      onSelectExtension: selectExtensionFromRail,
      onSelectFolder: selectFolder,
      onSelectThread: selectThread,
      onSelectedExtensionPanelChange: (extensionPanel) =>
        void setRouteSearch({ extensionPanel }, { history: "replace" }),
      onReviewPathChange: (reviewPath) => void setRouteSearch({ reviewPath }, { history: "replace" }),
      onReviewScopeChange: changeReviewScope,
      onSendPrompt: sendPrompt,
      onSelectWorkspacePanel: selectWorkspacePanel,
      onToggleSidebar: () => void setRouteSearch({ sidebar: !sidebarOpen }, { history: "replace" }),
    },
  };
}

function isDesignCanvasNotification(method: string): boolean {
  return (
    method === "design/documentChanged" || method === "design/selectionChanged" || method === "design/exportCompleted"
  );
}

function summarizeSwarmForTopBar(
  snapshot: SwarmSnapshot,
): { total: number; active: number; isSwarm: boolean } | undefined {
  if (!snapshot.hasSwarmData) {
    return undefined;
  }
  const workers = snapshot.owners.filter((owner) => owner.role !== "coordinator");
  const activeWorkers = workers.filter(
    (owner) => owner.status === "running" || owner.status === "queued" || owner.status === "waiting_for_approval",
  ).length;
  const total =
    workers.length > 0
      ? workers.length
      : snapshot.counts.issuesTotal > 0
        ? snapshot.counts.issuesTotal
        : snapshot.counts.boardTotal > 0
          ? snapshot.counts.boardTotal
          : (snapshot.progress?.total ?? snapshot.counts.ownersTotal);
  if (total <= 0) {
    return undefined;
  }
  const active =
    workers.length > 0
      ? activeWorkers
      : snapshot.progress?.active
        ? Math.max(
            1,
            snapshot.progress.total -
              snapshot.progress.completed -
              snapshot.progress.failed -
              snapshot.progress.aborted,
          )
        : snapshot.isLive
          ? 1
          : 0;
  const isSwarm = Boolean(
    snapshot.teamId ||
    snapshot.mode === "team" ||
    snapshot.mode === "fanout" ||
    snapshot.mode === "mixed" ||
    snapshot.progress !== null ||
    snapshot.channels.length > 0 ||
    snapshot.board.some((entry) => entry.source !== "lifecycle") ||
    workers.length > 1,
  );
  return { total, active, isSwarm };
}
