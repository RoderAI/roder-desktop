import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useShallow } from "zustand/react/shallow";
import { Check, ChevronDown, Cloud, Folder, FolderPlus, MessageSquare } from "lucide-react";
import { AgentWaitCards } from "@/components/agent-wait-card";
import { McpAuthWaitCards } from "@/components/mcp-auth-wait-card";
import { MarkdownShellProvider } from "@/components/markdown-shell-block";
import { useAppShell } from "@/components/app-shell-context";
import { Composer } from "@/components/composer";
import { ClaudeCodeMenu } from "@/components/claude-code-menu";
import { NativeCommandOutput } from "@/components/native-command-output";
import { NativeModelPicker } from "@/components/native-model-picker";
import { IndexedTranscript as Transcript } from "@/components/indexed-transcript";
import { isRemoteRunner, isRemoteWorkspaceId, remoteRunnerLabel, type CloudMachine } from "@/lib/cloud-machines";
import { emptyThreadHistoryState } from "@/lib/thread-history-state";
import { loadTranscriptNavigationMessage } from "@/lib/transcript-navigation-loading";
import { Separator } from "@/components/ui/separator";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { openWorkspacePanelTab } from "@/lib/route-search";
import { threadSelectionForRoute } from "@/lib/route-selection";
import { threadTitle } from "@/lib/roder-thread";
import { normalizeWorkspacePath, normalizedTimestamp, type FolderOption } from "@/lib/workspace-thread-options";
import { mergedCommandDescriptors } from "@/lib/native-commands";
import { collectOtherBackendModels } from "@/lib/model-picker";
import { visibleModelsFor } from "@/lib/roder-models";
import { claudeCommandCatalog, claudeMenuInvocation, type ClaudeMenuInvocation } from "@/lib/claude-code-menu";
import type { CommandInvocation } from "@/lib/roder-commands";
import { useActiveThreadMessages, useShowWorkingIndicator } from "@/hooks/use-roder-agent";
import { useCloudMachinesStore } from "@/stores/cloud-machines-store";
import { useCommandsStore } from "@/stores/commands-store";
import { useRoderStore } from "@/stores/roder-store";
import { skillsLoadContextKey, useSkillsStore } from "@/stores/skills-store";
import type { RoderThread, SubagentLifecycleEvent, Workspace } from "@/types/roder";

const emptySubagentLifecycleEvents: SubagentLifecycleEvent[] = [];

const transcriptComposerGapPx = 24;
const composerGuardFadeHeightPx = 88;
const initialComposerStackHeightPx = 160;

export function ChatPage({ route, threadId }: { route: "new" | "thread"; threadId?: string }): React.JSX.Element {
  const shell = useAppShell();
  const navigate = useNavigate();
  const {
    agent,
    activeThreadBusy,
    canScrollTranscriptToBottom,
    closeNativeModelPicker,
    composerAttachments,
    composerFocusSignal,
    nativeModelPickerOpen,
    nativeCommandOutput,
    newProject,
    followSignal,
    folderOptions,
    setCanScrollTranscriptToBottom,
    setComposerAttachments,
    setRouteSearch,
    followBottom,
    selectNativeCommandModel,
    sendCommandInvocation,
    sendPrompt,
    steerPrompt,
    localTranscriptOffset,
  } = shell;
  const cloudMachines = useCloudMachinesStore((state) => state.machines);
  const selectedCloudMachineId = useCloudMachinesStore((state) => state.selectedMachineId);
  const selectCloudMachine = useCloudMachinesStore((state) => state.select);
  const commands = useCommandsStore((state) => state.commands);
  const baseCommands = mergedCommandDescriptors(commands);
  const mergedCommands = agent.activeBackend === "claude-code" ? claudeCommandCatalog(baseCommands) : baseCommands;
  const commandsLoaded = useCommandsStore((state) => state.loaded);
  const commandsLoading = useCommandsStore((state) => state.loading);
  const loadCommands = useCommandsStore((state) => state.load);
  const skills = useSkillsStore((state) => state.skills);
  const skillsLoaded = useSkillsStore((state) => state.loaded);
  const skillsLoadedContextKey = useSkillsStore((state) => state.loadedContextKey);
  const skillsLoading = useSkillsStore((state) => state.loading);
  const loadSkills = useSkillsStore((state) => state.load);
  const { activeThreadId, selectThread } = agent;
  const routeActiveThreadId = threadId || (route === "new" ? "" : activeThreadId);
  const [claudeMenu, setClaudeMenu] = useState<{ threadId: string; invocation: ClaudeMenuInvocation } | null>(null);
  const [claudeMenuError, setClaudeMenuError] = useState<string | null>(null);
  const [menuThreadId, setMenuThreadId] = useState(routeActiveThreadId);
  if (menuThreadId !== routeActiveThreadId) {
    setMenuThreadId(routeActiveThreadId);
    setClaudeMenu(null);
    setClaudeMenuError(null);
  }
  const claudeActivity = useRoderStore(
    useShallow((state) => {
      const thread = state.threadDetails[routeActiveThreadId];
      const turns = thread?.agentBackend === "claude-code" ? thread.turns : undefined;
      return {
        caption: turns?.findLast((turn) => turn.id === thread?.status.activeTurnId)?.workingStatus,
        usage: turns?.findLast((turn) => turn.status !== "inProgress" && turn.usage)?.usage,
        isClaudeThread: thread?.agentBackend === "claude-code",
      };
    }),
  );
  async function submitCommand(invocation: CommandInvocation) {
    setClaudeMenuError(null);
    const nativeMenu = agent.activeBackend === "claude-code" ? claudeMenuInvocation(invocation) : null;
    if (!nativeMenu) return sendCommandInvocation(invocation);
    if (!routeActiveThreadId || !claudeActivity.isClaudeThread) {
      setClaudeMenuError("Start a Claude Code conversation to open its menu.");
    } else if (activeThreadBusy) {
      setClaudeMenuError("Finish the current Claude Code turn to open its menu.");
    } else {
      setClaudeMenu({ threadId: routeActiveThreadId, invocation: nativeMenu });
    }
  }
  const providers = useRoderStore((state) => state.providers);
  const otherBackendModels = collectOtherBackendModels({
    activeBackend: agent.activeBackend,
    agentBackends: agent.agentBackends,
    roderModels: visibleModelsFor(agent.allModels, agent.hiddenModelIds),
    roderProviders: providers,
  });
  const history = useRoderStore((state) => state.threadHistoryByThread[routeActiveThreadId] ?? emptyThreadHistoryState);
  const loadOlderHistory = useRoderStore((state) => state.loadOlderThreadHistory);
  const reviewThread = useRoderStore(
    useShallow((state) => {
      const thread =
        state.threadDetails[routeActiveThreadId] ?? state.threads.find((thread) => thread.id === routeActiveThreadId);
      return {
        cwd: thread?.cwd,
        remote: isRemoteRunner(thread?.runner) || isRemoteWorkspaceId(thread?.workspaceId),
      };
    }),
  );
  const desktop = window.roderDesktop;
  const shellTarget =
    routeActiveThreadId &&
    reviewThread.cwd?.startsWith("/") &&
    !reviewThread.remote &&
    (desktop?.platform === "darwin" || desktop?.platform === "linux") &&
    desktop.runMarkdownShellCommand
      ? { cwd: reviewThread.cwd, run: desktop.runMarkdownShellCommand }
      : null;
  const messages = useActiveThreadMessages();
  const showWorkingIndicator = useShowWorkingIndicator(routeActiveThreadId);
  const subagentLifecycleEvents = useRoderStore(
    (state) => state.subagentLifecycleByThread[routeActiveThreadId] ?? emptySubagentLifecycleEvents,
  );
  const composerStackRef = useRef<HTMLDivElement | null>(null);
  const [composerStackHeight, setComposerStackHeight] = useState(initialComposerStackHeightPx);
  const newRouteReadyForCreatedThreadRef = useRef(false);
  const clearingActiveThreadForNewRouteRef = useRef(false);
  const transcriptBottomInsetPx = composerStackHeight + transcriptComposerGapPx;
  const transcriptMessages =
    localTranscriptOffset?.threadId === (activeThreadId || "new-thread")
      ? messages.slice(localTranscriptOffset.hiddenMessageCount)
      : messages;
  const composerQueueBusy = activeThreadBusy || agent.busy;
  const showNewAgentEmptyState = route === "new" && transcriptMessages.length === 0 && !showWorkingIndicator;
  const showScrollToBottom = showNewAgentEmptyState ? false : canScrollTranscriptToBottom;
  const composerGuardStyle = {
    height: composerStackHeight + (showScrollToBottom ? composerGuardFadeHeightPx : 0),
  };

  useEffect(() => {
    const skillsContext = {
      workspaceId: agent.selectedWorkspaceId,
      rootId: agent.selectedRootId,
      cwd: agent.selectedWorkspaceCwd,
    };
    const contextKey = skillsLoadContextKey(skillsContext);
    if (agent.status.state === "ready" && !skillsLoading && (!skillsLoaded || skillsLoadedContextKey !== contextKey)) {
      void loadSkills(skillsContext);
    }
  }, [
    agent.status.state,
    agent.selectedRootId,
    agent.selectedWorkspaceCwd,
    agent.selectedWorkspaceId,
    loadSkills,
    skillsLoaded,
    skillsLoadedContextKey,
    skillsLoading,
  ]);

  useEffect(() => {
    if (agent.status.state === "ready" && !commandsLoaded && !commandsLoading) {
      void loadCommands();
    }
  }, [agent.status.state, commandsLoaded, commandsLoading, loadCommands]);

  useLayoutEffect(() => {
    const node = composerStackRef.current;
    if (!node) {
      return;
    }

    const syncHeight = () => {
      setComposerStackHeight(Math.ceil(node.getBoundingClientRect().height));
    };
    const resizeObserver = new ResizeObserver(syncHeight);
    syncHeight();
    resizeObserver.observe(node);
    return () => resizeObserver.disconnect();
  }, []);

  useEffect(() => {
    if (route === "new") {
      if (!activeThreadId) {
        newRouteReadyForCreatedThreadRef.current = true;
        clearingActiveThreadForNewRouteRef.current = false;
        return;
      }
      if (!newRouteReadyForCreatedThreadRef.current && !clearingActiveThreadForNewRouteRef.current) {
        const selection = threadSelectionForRoute({ route, activeThreadId });
        if (selection) {
          clearingActiveThreadForNewRouteRef.current = true;
          void selectThread(selection.threadId, { pushHistory: selection.pushHistory });
        }
      }
      return;
    }
    newRouteReadyForCreatedThreadRef.current = false;
    clearingActiveThreadForNewRouteRef.current = false;
    const selection = threadSelectionForRoute({
      route,
      threadId: threadId ?? "",
      activeThreadId,
    });
    if (selection) {
      void selectThread(selection.threadId, { pushHistory: selection.pushHistory });
    }
  }, [activeThreadId, route, selectThread, threadId]);

  useEffect(() => {
    if (route === "new" && activeThreadId && newRouteReadyForCreatedThreadRef.current) {
      void navigate({
        to: "/threads/$threadId",
        params: { threadId: activeThreadId },
        replace: true,
        search: true,
      });
    }
  }, [activeThreadId, navigate, route]);

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      {showNewAgentEmptyState ? (
        <NewAgentEmptyState
          activeFolderPath={agent.selectedWorkspaceCwd}
          projects={projectOptionsForEmptyState(agent.workspaces, folderOptions, agent.selectedWorkspaceCwd)}
          cloudMachines={cloudMachines}
          selectedCloudMachineId={selectedCloudMachineId}
          recentThreads={recentThreadsForEmptyState(agent.threads)}
          composerBottomInsetPx={transcriptBottomInsetPx}
          onNewProject={newProject}
          onSelectFolder={(path) => {
            selectCloudMachine("");
            agent.stageNewThread(path);
          }}
          onSelectCloudMachine={(machineId) => {
            selectCloudMachine(machineId);
          }}
          onOpenCloudSettings={() => {
            void navigate({ to: "/settings/$section", params: { section: "cloud-machines" }, search: true });
          }}
          onSelectThread={(selectedThreadId) => {
            void navigate({ to: "/threads/$threadId", params: { threadId: selectedThreadId }, search: true });
            void agent.selectThread(selectedThreadId, { pushHistory: false });
          }}
        />
      ) : (
        <MarkdownShellProvider target={shellTarget}>
          <Transcript
            activeTurnId={agent.activeTurnId}
            messages={transcriptMessages}
            followSignal={followSignal}
            bottomInsetPx={transcriptBottomInsetPx}
            scrollStateKey={`${routeActiveThreadId || "new-thread"}:${history.requestId}`}
            historyCursor={history.before}
            historyLoading={history.loading}
            hasOlderHistory={history.hasMore}
            loadingOlderHistory={history.loadingOlder}
            historyError={history.error}
            navigationThreadId={routeActiveThreadId}
            onLoadNavigationMessage={(id, isCancelled, signal) =>
              loadTranscriptNavigationMessage(routeActiveThreadId, id, isCancelled, signal)
            }
            onLoadOlderHistory={() => loadOlderHistory(routeActiveThreadId)}
            onRetryHistory={() => selectThread(routeActiveThreadId, { pushHistory: false, refreshHistory: true })}
            showWorkingIndicator={showWorkingIndicator}
            workingStatus={claudeActivity.caption}
            subagentLifecycleEvents={subagentLifecycleEvents}
            onOpenSubagentsPanel={() => {
              void setRouteSearch((current) => openWorkspacePanelTab(current, "subagents"), { history: "replace" });
            }}
            onCanScrollToBottomChange={setCanScrollTranscriptToBottom}
          />
        </MarkdownShellProvider>
      )}
      <div className="pointer-events-none absolute bottom-0 left-0 right-2 z-10">
        <div
          className="chat-composer-guard"
          data-fade={showScrollToBottom ? "true" : undefined}
          style={composerGuardStyle}
        />
      </div>
      <div ref={composerStackRef} className="pointer-events-none absolute inset-x-0 bottom-0 z-20">
        <div className="pointer-events-auto relative">
          <McpAuthWaitCards
            requests={agent.pendingMcpAuthRequests}
            onSkip={agent.mcpAuthSkip}
            onApiKeySubmit={agent.mcpAuthApiKeySubmit}
            onOAuthStart={agent.mcpOAuthStart}
          />
          <AgentWaitCards
            requests={agent.waitRequests}
            onResolveApproval={agent.resolveApproval}
            onResolveUserInput={agent.resolveUserInput}
            onExitPlan={agent.exitPlan}
          />
          {nativeModelPickerOpen && (
            <NativeModelPicker
              models={agent.models}
              otherBackendModels={otherBackendModels}
              selectedModel={agent.selectedModel}
              selectedModelProvider={agent.selectedModelProvider}
              onDismiss={closeNativeModelPicker}
              onSelect={(modelId, modelProvider, targetBackend) => {
                if (targetBackend && targetBackend !== agent.activeBackend) {
                  void agent.selectAgentBackend(targetBackend).then(() => {
                    selectNativeCommandModel(modelId, modelProvider);
                  });
                  return;
                }
                selectNativeCommandModel(modelId, modelProvider);
              }}
            />
          )}
          <NativeCommandOutput output={nativeCommandOutput} />
          {claudeMenu?.threadId === routeActiveThreadId && (
            <ClaudeCodeMenu
              threadId={claudeMenu.threadId}
              invocation={claudeMenu.invocation}
              onClose={() => setClaudeMenu(null)}
            />
          )}
          {claudeMenuError && (
            <p role="alert" className="mx-auto mb-3 w-full max-w-3xl px-5 text-sm text-destructive">
              {claudeMenuError}
            </p>
          )}
          {!activeThreadBusy && claudeActivity.usage && (
            <p
              className="mx-auto mb-1 max-w-3xl px-5 text-right text-xs tabular-nums text-muted-foreground"
              title={`${(claudeActivity.usage.cached_prompt_tokens ?? 0).toLocaleString()} cached input · ${(claudeActivity.usage.cache_creation_prompt_tokens ?? 0).toLocaleString()} cache writes`}
            >
              Last turn · {claudeActivity.usage.prompt_tokens.toLocaleString()} input ·{" "}
              {claudeActivity.usage.completion_tokens.toLocaleString()} output
            </p>
          )}
          {agent.error && (
            <div className="mx-auto mb-3 w-full max-w-3xl px-5 text-base text-destructive">{agent.error}</div>
          )}
          <Composer
            activeThreadId={activeThreadId}
            hasMessages={transcriptMessages.length > 0}
            attachmentContextKey={`${agent.selectedWorkspaceId}:${agent.selectedRootId}:${agent.selectedWorkspaceCwd}`}
            busy={activeThreadBusy}
            queueBusy={composerQueueBusy}
            commands={mergedCommands}
            models={agent.models}
            routingOptions={agent.routingOptions}
            skills={skills}
            selectedModel={agent.selectedModel}
            selectedModelProvider={agent.selectedModelProvider}
            selectedSelectionMode={agent.selectedSelectionMode}
            agentSwarmMode={agent.agentSwarmMode}
            agentSwarmModeAvailable={agent.agentSwarmModeAvailable}
            fastMode={agent.fastMode}
            selectedReasoning={agent.selectedReasoning}
            attachments={composerAttachments}
            queuedPrompts={agent.queuedPrompts}
            focusSignal={composerFocusSignal}
            showScrollToBottom={showScrollToBottom}
            onSelectedModelChange={(model, provider) => void agent.setSelectedModel(model, provider)}
            onSelectedAutoModelChange={(optionId) => void agent.setSelectedAutoModel(optionId)}
            onAgentSwarmModeChange={(enabled) => void agent.setAgentSwarmMode(enabled)}
            onFastModeChange={(enabled) => void agent.setFastMode(enabled)}
            onSelectedReasoningChange={agent.setSelectedReasoning}
            onScrollToBottom={followBottom}
            onAttachmentsChange={setComposerAttachments}
            onQueuePrompt={agent.addQueuedPrompt}
            onRemoveQueuedPrompt={agent.removeQueuedPrompt}
            onCommandSubmit={submitCommand}
            onSend={sendPrompt}
            onSteer={steerPrompt}
            onStop={agent.stopTurn}
          />
        </div>
      </div>
    </div>
  );
}

function NewAgentEmptyState({
  activeFolderPath,
  projects,
  cloudMachines = [],
  selectedCloudMachineId = "",
  recentThreads,
  composerBottomInsetPx,
  onSelectFolder,
  onSelectCloudMachine,
  onOpenCloudSettings,
  onSelectThread,
  onNewProject,
}: {
  activeFolderPath: string;
  projects: ProjectOption[];
  cloudMachines?: CloudMachine[];
  selectedCloudMachineId?: string;
  recentThreads: RoderThread[];
  composerBottomInsetPx: number;
  onSelectFolder: (path: string) => void;
  onSelectCloudMachine?: (machineId: string) => void;
  onOpenCloudSettings?: () => void;
  onSelectThread: (threadId: string) => void;
  onNewProject: () => void;
}): React.JSX.Element {
  const activeFolderKey = normalizeWorkspacePath(activeFolderPath);
  const activeProject = projects.find((project) => normalizeWorkspacePath(project.path) === activeFolderKey);
  const activeProjectLabel = activeProject?.name ?? folderLabel(activeFolderPath);
  const selectedMachine = cloudMachines.find((machine) => machine.id === selectedCloudMachineId) ?? null;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-8" style={{ paddingBottom: composerBottomInsetPx }}>
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col items-center justify-center py-8 text-center">
        <div className="mb-6 flex size-12 items-center justify-center rounded-2xl bg-muted/40 text-muted-foreground">
          {selectedMachine ? <Cloud className="size-5" /> : <MessageSquare className="size-5" />}
        </div>
        <h2 className="text-base font-semibold text-foreground">Start a new agent</h2>
        <p className="mt-2 max-w-md text-base font-normal leading-6 text-muted-foreground">
          {selectedMachine
            ? `Working remotely in ${selectedMachine.name} (${selectedMachine.workspace}).`
            : "Pick a project or cloud workspace, then tell Roder what you want to build, fix, or explore."}
        </p>
        <div className="mt-5">
          <ProjectPicker
            projects={projects}
            cloudMachines={cloudMachines}
            selectedCloudMachineId={selectedCloudMachineId}
            activeFolderPath={activeFolderPath}
            activeFolderLabel={activeProjectLabel}
            onSelectFolder={onSelectFolder}
            onSelectCloudMachine={onSelectCloudMachine}
            onOpenCloudSettings={onOpenCloudSettings}
            onNewProject={onNewProject}
          />
        </div>
        <RecentThreads threads={recentThreads} cloudMachines={cloudMachines} onSelectThread={onSelectThread} />
      </div>
    </div>
  );
}

export function ProjectPicker({
  projects,
  cloudMachines = [],
  selectedCloudMachineId = "",
  activeFolderPath,
  activeFolderLabel,
  onSelectFolder,
  onSelectCloudMachine,
  onOpenCloudSettings,
  onNewProject,
}: {
  projects: ProjectOption[];
  cloudMachines?: CloudMachine[];
  selectedCloudMachineId?: string;
  activeFolderPath: string;
  activeFolderLabel: string;
  onSelectFolder: (path: string) => void;
  onSelectCloudMachine?: (machineId: string) => void;
  onOpenCloudSettings?: () => void;
  onNewProject: () => void;
}): React.JSX.Element {
  const activeFolderKey = normalizeWorkspacePath(activeFolderPath);
  const selectedMachine = cloudMachines.find((machine) => machine.id === selectedCloudMachineId) ?? null;
  const triggerLabel = selectedMachine ? selectedMachine.name : activeFolderLabel;
  const triggerTitle = selectedMachine
    ? `${selectedMachine.providerId} · ${selectedMachine.workspace}`
    : activeFolderPath;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        variant="pill"
        className="h-8 max-w-[320px] bg-card px-3 text-base shadow-sm ring-1 ring-border/70 hover:bg-card"
        aria-label={`Choose project: ${triggerLabel}`}
        title={triggerTitle}
      >
        {selectedMachine ? (
          <Cloud className="size-4 shrink-0 text-muted-foreground" />
        ) : (
          <Folder className="size-4 shrink-0 text-muted-foreground" />
        )}
        <span className="min-w-0 truncate">{triggerLabel}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" side="bottom" sideOffset={8} className="w-[340px] rounded-xl p-1">
        {cloudMachines.length > 0 && onSelectCloudMachine && (
          <>
            <DropdownMenuGroup className="max-h-[180px] overflow-y-auto">
              <div className="px-2 pb-1 pt-1 text-base font-medium text-muted-foreground">Cloud workspaces</div>
              {cloudMachines.map((machine) => {
                const selected = machine.id === selectedCloudMachineId;
                return (
                  <DropdownMenuItem
                    key={machine.id}
                    selected={selected}
                    className="h-8 rounded-lg px-2 text-base"
                    onSelect={() => onSelectCloudMachine(machine.id)}
                  >
                    <Cloud className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate text-foreground">{machine.name}</span>
                    <span className="shrink-0 font-mono text-sm text-muted-foreground">{machine.workspace}</span>
                    {selected && <Check className="size-3.5 shrink-0 text-primary" />}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuGroup>
            <Separator className="my-1" />
          </>
        )}
        <DropdownMenuGroup className="max-h-[260px] overflow-y-auto">
          <div className="px-2 pb-1 pt-1 text-base font-medium text-muted-foreground">Projects</div>
          {projects.length > 0 ? (
            projects.map((project) => {
              const selected = !selectedMachine && normalizeWorkspacePath(project.path) === activeFolderKey;
              return (
                <DropdownMenuItem
                  key={project.path}
                  selected={selected}
                  className="h-8 rounded-lg px-2 text-base"
                  onSelect={() => onSelectFolder(project.path)}
                >
                  <Folder className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-foreground">{project.name}</span>
                  <span className="shrink-0 text-base text-muted-foreground">
                    {threadCountLabel(project.threadCount)}
                  </span>
                  {selected && <Check className="size-3.5 shrink-0 text-primary" />}
                </DropdownMenuItem>
              );
            })
          ) : (
            <div className="px-2 py-4 text-base text-muted-foreground">No projects yet</div>
          )}
        </DropdownMenuGroup>
        <Separator className="my-1" />
        <DropdownMenuItem aria-label="Add project" className="h-8 rounded-lg px-2 text-base" onSelect={onNewProject}>
          <FolderPlus className="size-4 shrink-0 text-muted-foreground" />
          <span>Add project</span>
        </DropdownMenuItem>
        {onOpenCloudSettings && (
          <DropdownMenuItem
            aria-label="Manage cloud workspaces"
            className="h-8 rounded-lg px-2 text-base"
            onSelect={onOpenCloudSettings}
          >
            <Cloud className="size-4 shrink-0 text-muted-foreground" />
            <span>Manage cloud machines</span>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function RecentThreads({
  threads,
  cloudMachines = [],
  onSelectThread,
}: {
  threads: RoderThread[];
  cloudMachines?: CloudMachine[];
  onSelectThread: (threadId: string) => void;
}): React.JSX.Element {
  return (
    <section className="mt-8 w-full max-w-xl text-left" aria-labelledby="new-agent-recent-threads-heading">
      <h3 id="new-agent-recent-threads-heading" className="text-base font-semibold text-foreground">
        Recent threads
      </h3>
      <p className="mt-1 text-sm font-normal text-muted-foreground">Jump back into your last work.</p>
      <div className="mt-3 flex flex-col gap-1.5">
        {threads.length > 0 ? (
          threads.map((thread) => {
            const remote = isRemoteRunner(thread.runner);
            const subtitle =
              remote && thread.runner
                ? `${remoteRunnerLabel(thread.runner, cloudMachines)} · ${thread.runner.workspace}`
                : folderLabel(thread.cwd);
            return (
              <button
                key={thread.id}
                type="button"
                className={cn(
                  "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left outline-none transition-colors",
                  "hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring",
                )}
                onClick={() => void onSelectThread(thread.id)}
              >
                {remote ? (
                  <Cloud className="size-4 shrink-0 text-muted-foreground" />
                ) : (
                  <MessageSquare className="size-4 shrink-0 text-muted-foreground" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base font-medium text-foreground">{threadTitle(thread)}</span>
                  <span className="block truncate text-sm font-normal text-muted-foreground">{subtitle}</span>
                </span>
                <span className="shrink-0 text-sm font-normal text-muted-foreground">
                  {relativeAge(thread.updatedAt)}
                </span>
                <ChevronDown className="size-4 shrink-0 -rotate-90 text-muted-foreground/70" aria-hidden="true" />
              </button>
            );
          })
        ) : (
          <div className="rounded-xl bg-muted/30 px-3 py-3 text-base font-normal text-muted-foreground">
            No recent threads yet.
          </div>
        )}
      </div>
    </section>
  );
}

function recentThreadsForEmptyState(threads: RoderThread[]): RoderThread[] {
  return threads
    .filter((thread) => !thread.id.startsWith("demo-"))
    .toSorted((left, right) => normalizedTimestamp(right.updatedAt) - normalizedTimestamp(left.updatedAt))
    .slice(0, 3);
}

type ProjectOption = {
  path: string;
  name: string;
  updatedAt: number;
  threadCount: number;
};

function projectOptionsForEmptyState(
  workspaces: Workspace[],
  folders: FolderOption[],
  activeFolderPath: string,
): ProjectOption[] {
  const projectsByPath = new Map<string, ProjectOption>();
  for (const folder of folders) {
    const key = normalizeWorkspacePath(folder.path);
    if (!key) {
      continue;
    }
    projectsByPath.set(key, { ...folder, path: key });
  }

  for (const workspace of workspaces) {
    for (const root of workspace.roots) {
      const path = normalizeWorkspacePath(root.path);
      if (!path || projectsByPath.has(path)) {
        continue;
      }
      projectsByPath.set(path, {
        path,
        name: root.name || workspace.name || folderLabel(path),
        updatedAt: normalizedTimestamp(workspace.updatedAt),
        threadCount: 0,
      });
    }
  }

  const activeFolderKey = normalizeWorkspacePath(activeFolderPath);
  return Array.from(projectsByPath.values()).toSorted((left, right) => {
    if (normalizeWorkspacePath(left.path) === activeFolderKey) {
      return -1;
    }
    if (normalizeWorkspacePath(right.path) === activeFolderKey) {
      return 1;
    }
    return right.updatedAt - left.updatedAt || left.name.localeCompare(right.name);
  });
}

function folderLabel(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() || "Select project";
}

function threadCountLabel(count: number): string {
  return count === 1 ? "1 thread" : `${count} threads`;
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
