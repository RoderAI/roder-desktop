import { worktreeMatchesFolder, type DraftWorktree } from "@/lib/local-worktrees";
import { roderIpc } from "@/lib/roder-ipc";
import {
  compactHiddenModelIds,
  configuredModelsFor,
  effectiveSelectedModel,
  isRetiredModel,
  mergeModelCatalogs,
  resolveReasoningEffort,
  selectedModelProvider,
  selectedModelRecord,
  visibleModelsFor,
} from "@/lib/roder-models";
import { upsertThread } from "@/lib/roder-thread";
import { normalizeCwd, normalizeThreadCwd, normalizeThreadsCwd, upsertWorkspaceRecent } from "@/lib/roder-workspaces";
import { runStaleEmptyThreadCleanup } from "@/lib/thread-cleanup";
import { FAST_MODE_SERVICE_TIER, isFastModeTier, supportsFastMode } from "@/lib/unified-model-picker";
import { useCloudMachinesStore } from "@/stores/cloud-machines-store";
import type { AgentBackendId } from "@/types/roder";
import {
  defaultModelForBackend,
  firstThreadId,
  modelsForBackend,
  moveNewThreadQueuedPrompts,
  normalizePolicyMode,
  normalizeReasoningEffort,
  realThreads,
  removeThreadGoal,
  threadBackendFor,
  threadWithPromptPreview,
} from "./helpers";
import {
  concreteSelection,
  configuredAutoOptionId,
  draftComposerControls,
  listProvidersForBootstrap,
  manualSelection,
  modelSelectChoice,
  modelsFromProviders,
  normalizeModelRecords,
  readAgentBackendsForBootstrap,
  setThreadControls,
} from "./model-helpers";
import { pruneThreadDetailsCache, upsertThreadDetailCache } from "./thread-details-lru";
import type { RoderStore, RoderStoreGet, RoderStoreSet } from "./types";
import {
  ensureWorkspaceSelection,
  listWorkspacesForBootstrap,
  resolveWorkspaceSelection,
  selectedRootForWorkspace,
  threadStartWorkspace,
  upsertWorkspace,
  workspaceSelectionPatchForCwd,
} from "./workspaces";

export async function startThreadForSelection(set: RoderStoreSet, get: RoderStoreGet): Promise<void> {
  await createThreadForPrompt(set, get, undefined, { recordHistory: true, clearBusy: true });
}

export async function createThreadForPrompt(
  set: RoderStoreSet,
  get: RoderStoreGet,
  initialPrompt?: string,
  options: { recordHistory?: boolean; clearBusy?: boolean; agentBackend?: AgentBackendId } = {},
): Promise<string> {
  const state = get();
  const requestedBackend = options.agentBackend ?? state.activeBackend;
  const cloudMachineId = requestedBackend === "roder" ? useCloudMachinesStore.getState().selectedMachineId : undefined;
  const workspaceSelection = await ensureWorkspaceSelection(state, set);
  const draftWorktree = state.draftWorktree;
  const useWorktree =
    initialPrompt !== undefined &&
    requestedBackend === "roder" &&
    !cloudMachineId &&
    worktreeMatchesFolder(draftWorktree, {
      workspaceId: workspaceSelection.workspace.id,
      rootId: workspaceSelection.root.id,
    });
  const usePromptControls = initialPrompt !== undefined;
  const policyMode = state.activeThreadId ? undefined : state.draftComposerPreferences.policyMode;
  const backendModels = modelsForBackend(state, requestedBackend);
  const externalDefault = requestedBackend !== "roder" ? defaultModelForBackend(state, requestedBackend) : undefined;
  const selectionSource = usePromptControls
    ? {
        selectionMode: state.selectedSelectionMode,
        model: state.selectedModel || externalDefault?.id || state.defaultModel,
        provider: state.selectedModelProvider || externalDefault?.modelProvider || state.defaultModelProvider,
        reasoning: state.selectedReasoning,
      }
    : requestedBackend !== "roder"
      ? {
          selectionMode: manualSelection(
            externalDefault?.modelProvider || requestedBackend,
            externalDefault?.id || state.selectedModel,
            externalDefault?.defaultReasoningEffort || state.selectedReasoning,
          ),
          model: state.selectedModel || externalDefault?.id || "",
          provider: requestedBackend,
          reasoning: state.selectedReasoning || externalDefault?.defaultReasoningEffort || "medium",
        }
      : {
          selectionMode: state.defaultSelectionMode,
          model: state.defaultModel,
          provider: state.defaultModelProvider,
          reasoning: state.defaultReasoning,
        };
  const selectionMode =
    selectionSource.selectionMode ??
    manualSelection(selectionSource.provider, selectionSource.model, selectionSource.reasoning);
  const concrete = concreteSelection(selectionMode);
  const requestedModel = concrete.model || selectionSource.model;
  const requestedProvider = concrete.provider || selectionSource.provider;
  const model =
    requestedBackend === "roder"
      ? effectiveSelectedModel(state.models, state.hiddenModelIds, requestedModel, requestedProvider)
      : (selectedModelRecord(backendModels, requestedModel, requestedProvider) ?? backendModels[0]);
  const selectedModel = model?.id ?? requestedModel;
  const selectedProvider =
    model?.modelProvider ??
    selectedModelProvider(backendModels, selectedModel, requestedProvider) ??
    (requestedBackend === "roder" ? requestedProvider : requestedBackend);
  const resolvedBackend: AgentBackendId =
    requestedBackend !== "roder" ? requestedBackend : selectedProvider === "antigravity" ? "antigravity" : "roder";
  // The engine rejects an effort the model does not advertise, so send only one it accepts.
  const reasoning = resolveReasoningEffort(model, selectionSource.reasoning) ?? undefined;
  const requestedFastMode = usePromptControls ? state.fastMode : (state.draftComposerPreferences.fastMode ?? false);
  const fastMode =
    requestedFastMode &&
    !configuredAutoOptionId(selectionMode) &&
    supportsFastMode(
      model
        ? { harness: resolvedBackend, item: { type: "model", model: { ...model, modelProvider: selectedProvider } } }
        : undefined,
    );
  const start = (worktreePath?: string) =>
    roderIpc.startThread(selectedModel, threadStartWorkspace(workspaceSelection), selectedProvider, reasoning, {
      cloudMachineId,
      worktreePath,
      ...(resolvedBackend === "roder" ? {} : { agentBackend: resolvedBackend }),
      ...(initialPrompt === undefined ? {} : { initialPrompt }),
      ...(fastMode ? { serviceTier: FAST_MODE_SERVICE_TIER } : {}),
      selection:
        resolvedBackend === "roder" && configuredAutoOptionId(selectionMode)
          ? modelSelectChoice(selectionMode, selectionSource.reasoning, state.models)
          : {
              type: "manual",
              provider: selectedProvider,
              model: selectedModel,
              reasoning,
            },
    });
  const result =
    useWorktree && resolvedBackend === "roder"
      ? await startWithDraftWorktree(set, get, draftWorktree, start)
      : await start();
  if (!result.thread) {
    throw new Error("roder app-server did not return a thread");
  }
  const thread = {
    ...normalizeThreadCwd(result.thread, get().status.cwd),
    agentBackend: result.thread.agentBackend ?? resolvedBackend,
  };
  const threadWithPreview = initialPrompt ? threadWithPromptPreview(thread, initialPrompt) : thread;
  const resolvedSelectionMode =
    threadWithPreview.selectionMode ||
    result.selectionMode ||
    manualSelection(
      threadWithPreview.modelProvider || selectedProvider || state.defaultModelProvider,
      threadWithPreview.model || result.model || selectedModel,
      result.reasoning || reasoning,
    );
  set((current) => {
    const nextThreads = upsertThread(current.threads, threadWithPreview);
    const cached = upsertThreadDetailCache(current, threadWithPreview.id, threadWithPreview, {
      activeThreadId: threadWithPreview.id,
      threads: nextThreads,
    });
    return {
      draftWorktree: null,
      workspaces: result.desktopWorktreeWorkspace
        ? upsertWorkspace(current.workspaces, result.desktopWorktreeWorkspace)
        : current.workspaces,
      threads: nextThreads,
      ...cached,
      threadGoalsByThread: removeThreadGoal(current.threadGoalsByThread, threadWithPreview.id),
      queuedPromptsByThread: moveNewThreadQueuedPrompts(current.queuedPromptsByThread, threadWithPreview.id),
      activeThreadId: threadWithPreview.id,
      selectedWorkspaceCwd: threadWithPreview.cwd,
      selectedWorkspaceId: threadWithPreview.workspaceId ?? workspaceSelection.workspace.id,
      selectedRootId: threadWithPreview.rootId ?? workspaceSelection.root.id,
      selectedModel: threadWithPreview.model || result.model || selectedModel,
      selectedModelProvider: threadWithPreview.modelProvider || selectedProvider || current.defaultModelProvider,
      selectedSelectionMode: resolvedSelectionMode,
      selectedReasoning: normalizeReasoningEffort(result.reasoning || reasoning),
      selectedPolicyMode: policyMode ?? current.defaultPolicyMode,
      agentSwarmMode: current.agentSwarmMode,
      fastMode,
      threadControlsByThread: setThreadControls(current.threadControlsByThread, threadWithPreview.id, {
        model: threadWithPreview.model || result.model || selectedModel,
        modelProvider: threadWithPreview.modelProvider || selectedProvider || current.defaultModelProvider,
        reasoning: normalizeReasoningEffort(result.reasoning || reasoning),
        policyMode,
        agentSwarmMode: current.agentSwarmMode,
        fastMode,
        selectionMode: resolvedSelectionMode,
      }),
      workspaceRecents: upsertWorkspaceRecent(current.workspaceRecents, threadWithPreview.cwd),
      backStack:
        options.recordHistory && current.activeThreadId
          ? [...current.backStack, { threadId: current.activeThreadId, at: Date.now() }].slice(-80)
          : current.backStack,
      forwardStack: options.recordHistory ? [] : current.forwardStack,
      busy: options.clearBusy ? false : current.busy,
    };
  });
  return threadWithPreview.id;
}

async function startWithDraftWorktree<T>(
  set: RoderStoreSet,
  get: RoderStoreGet,
  draft: DraftWorktree,
  start: (path: string) => Promise<T>,
): Promise<T> {
  if (get().worktreeSetupStep) throw new Error("A worktree checkout is already being prepared.");
  try {
    let path = draft.path;
    if (!path) {
      set({ worktreeSetupStep: "preparing" });
      const { workspaceId, rootId } = draft;
      const checkout = await window.roderDesktop.createThreadWorktree({ workspaceId, rootId }, (worktreeSetupStep) =>
        set({ worktreeSetupStep }),
      );
      path = checkout.path;
      if (get().draftWorktree === draft) set({ draftWorktree: { ...draft, path } });
    }
    set({ worktreeSetupStep: "starting-thread" });
    return await start(path);
  } finally {
    set({ worktreeSetupStep: null });
  }
}

type ThreadCreationActions = Pick<
  RoderStore,
  | "bootstrap"
  | "restart"
  | "newProject"
  | "newThread"
  | "stageNewThread"
  | "setDraftWorktree"
  | "syncWorktreeWorkspaces"
  | "setSelectedWorkspaceCwd"
  | "openWorkspaceFolder"
>;

export function createThreadCreationActions(set: RoderStoreSet, get: RoderStoreGet): ThreadCreationActions {
  return {
    setDraftWorktree: (draftWorktree) => set({ draftWorktree }),
    syncWorktreeWorkspaces: (workspaces) =>
      set((state) => {
        const current = workspaces.find((workspace) => workspace.id === state.selectedWorkspaceId);
        const fallback =
          current && !current.roots.some((root) => root.id === state.selectedRootId)
            ? selectedRootForWorkspace(current)
            : null;
        return {
          workspaces: workspaces.reduce(upsertWorkspace, state.workspaces),
          ...(fallback
            ? { selectedRootId: fallback.id, selectedWorkspaceCwd: fallback.path, draftWorktree: null }
            : {}),
        };
      }),
    setSelectedWorkspaceCwd: (cwd) => set((state) => workspaceSelectionPatchForCwd(state, cwd)),
    openWorkspaceFolder: async () => {
      const state = get();
      const folder = await roderIpc.openWorkspaceFolder(state.selectedWorkspaceCwd || state.status.cwd);
      if (!folder) {
        return null;
      }
      const created = await roderIpc.createWorkspace({ roots: [{ path: folder }], defaultRootPath: folder });
      set((current) => ({
        workspaces: upsertWorkspace(current.workspaces, created.workspace),
        selectedWorkspaceId: created.workspace.id,
        selectedRootId: created.workspace.defaultRootId,
        selectedWorkspaceCwd: selectedRootForWorkspace(created.workspace)?.path ?? folder,
      }));
      return created.workspace;
    },
    bootstrap: async () => {
      set({ busy: true, error: null });
      void get().refreshRoderThreadTitles();
      try {
        const readyStatus = await roderIpc.start();
        const [status, threadResult, modelResult, providerResult, settings, workspaceResult, backendsSnapshot] =
          await Promise.all([
            roderIpc.status().then((current) => (current.state === "starting" ? readyStatus : current)),
            roderIpc.listThreads(50),
            roderIpc.listModels(),
            listProvidersForBootstrap(),
            roderIpc.settings(),
            listWorkspacesForBootstrap(),
            readAgentBackendsForBootstrap(),
          ]);

        const threads = realThreads(normalizeThreadsCwd(threadResult.data, status.cwd));
        const current = get();
        const providers = providerResult.providers ?? [];
        const providerModels = modelsFromProviders(providers);
        const listedModels = normalizeModelRecords(Array.isArray(modelResult?.models) ? modelResult.models : []);
        const models = configuredModelsFor(mergeModelCatalogs(providerModels, listedModels), providers).filter(
          (model) => !isRetiredModel(model),
        );
        const hiddenModelIds = compactHiddenModelIds(models, current.hiddenModelIds);
        const visibleModels = visibleModelsFor(models, hiddenModelIds);
        const activeThreadId = threads.some((thread) => thread.id === current.activeThreadId)
          ? current.activeThreadId
          : firstThreadId(threads, "");
        const activeThread = threads.find((thread) => thread.id === activeThreadId);
        const workspaces = workspaceResult.workspaces ?? [];
        const workspaceSelection = resolveWorkspaceSelection(workspaces, {
          workspaceId: current.selectedWorkspaceId || activeThread?.workspaceId || "",
          rootId: current.selectedRootId || activeThread?.rootId || "",
          path: current.selectedWorkspaceCwd || activeThread?.cwd || status.cwd || "",
          baseCwd: status.cwd,
        });
        const selectedWorkspaceCwd = workspaceSelection?.root.path
          ? normalizeCwd(workspaceSelection.root.path, status.cwd)
          : normalizeCwd(current.selectedWorkspaceCwd || activeThread?.cwd || status.cwd || "", status.cwd);
        const currentSelectedModelRecord =
          visibleModels.find(
            (model) => model.id === settings.default_model && model.modelProvider === settings.default_provider,
          ) ??
          visibleModels.find((model) => model.isDefault) ??
          visibleModels[0];
        const currentSelectedModel = currentSelectedModelRecord?.id || settings.default_model;
        const currentSelectedModelProvider = currentSelectedModelRecord?.modelProvider || settings.default_provider;
        const defaultPolicyMode = normalizePolicyMode(settings.default_mode);
        const agentSwarmMode = Boolean(settings.agentSwarmMode ?? settings.agent_swarm_mode ?? false);
        const agentSwarmModeAvailable = Boolean(
          status.appServerMethods?.includes("thread/set_agent_swarm_mode") ||
          "agentSwarmMode" in settings ||
          "agent_swarm_mode" in settings,
        );
        const defaultReasoning = normalizeReasoningEffort(
          settings.default_reasoning || currentSelectedModelRecord?.defaultReasoningEffort,
        );
        const providerSelectionMode =
          providerResult.selectionMode ??
          manualSelection(
            currentSelectedModelProvider,
            currentSelectedModel,
            providerResult.active_reasoning || settings.default_reasoning,
          );
        const savedThreadControls = activeThreadId ? current.threadControlsByThread[activeThreadId] : undefined;
        const savedControls = activeThreadId ? savedThreadControls : current.draftComposerPreferences;

        const effectiveBackend: AgentBackendId = activeThread
          ? threadBackendFor(activeThread)
          : backendsSnapshot.activeBackend;
        const externalBackendModels =
          effectiveBackend !== "roder" ? (backendsSnapshot.backends[effectiveBackend]?.models ?? []) : [];
        const externalDefaultModel = externalBackendModels.find((model) => model.isDefault) ?? externalBackendModels[0];
        const resolvedSelectedModel =
          activeThread?.model ||
          (effectiveBackend !== "roder" ? externalDefaultModel?.id : undefined) ||
          currentSelectedModel;
        const resolvedSelectedModelProvider =
          activeThread?.modelProvider ||
          (effectiveBackend !== "roder" ? externalDefaultModel?.modelProvider || effectiveBackend : undefined) ||
          currentSelectedModelProvider;
        const resolvedActiveSelectionMode =
          activeThread?.selectionMode ??
          (effectiveBackend !== "roder"
            ? manualSelection(
                resolvedSelectedModelProvider,
                resolvedSelectedModel,
                externalDefaultModel?.defaultReasoningEffort || defaultReasoning,
              )
            : providerSelectionMode);

        set({
          status,
          threads,
          nextThreadCursor: threadResult.nextCursor ?? null,
          loadingMoreThreads: false,
          models,
          routingOptions: providerResult.routingOptions ?? [],
          providers,
          activeBackend: effectiveBackend,
          agentBackends: backendsSnapshot.backends,
          hiddenModelIds,
          defaultModel: currentSelectedModel,
          defaultModelProvider: currentSelectedModelProvider,
          defaultSelectionMode: providerSelectionMode,
          defaultReasoning,
          defaultPolicyMode,
          selectedWorkspaceCwd,
          workspaces,
          selectedWorkspaceId: workspaceSelection?.workspace.id ?? "",
          selectedRootId: workspaceSelection?.root.id ?? "",
          workspaceRecents: upsertWorkspaceRecent(current.workspaceRecents, selectedWorkspaceCwd),
          selectedModel: savedThreadControls?.model || resolvedSelectedModel,
          selectedModelProvider: savedThreadControls?.modelProvider || resolvedSelectedModelProvider,
          selectedSelectionMode: savedThreadControls?.selectionMode ?? resolvedActiveSelectionMode,
          selectedReasoning:
            savedControls?.reasoning ??
            (activeThread?.selectionMode?.reasoning
              ? normalizeReasoningEffort(activeThread.selectionMode.reasoning)
              : effectiveBackend !== "roder" && externalDefaultModel?.defaultReasoningEffort
                ? normalizeReasoningEffort(externalDefaultModel.defaultReasoningEffort)
                : defaultReasoning),
          selectedPolicyMode: savedControls?.policyMode ?? defaultPolicyMode,
          defaultAgentSwarmMode: agentSwarmMode,
          agentSwarmMode: savedThreadControls?.agentSwarmMode ?? agentSwarmMode,
          agentSwarmModeAvailable,
          fastMode: savedControls?.fastMode ?? isFastModeTier(activeThread?.serviceTier),
          activeThreadId,
          hydrated: true,
          busy: false,
          error: null,
        });

        if (activeThreadId) {
          void get().selectThread(activeThreadId, { pushHistory: false });
        }

        // Fire-and-forget: archive stale empty untitled threads without delaying boot.
        void runStaleEmptyThreadCleanup({
          listThreads: (limit, cursor) => roderIpc.listThreads(limit, cursor),
          archiveThread: (threadId) => roderIpc.archiveThread(threadId),
          refreshThreads: () => get().refreshThreads(),
          getActiveThreadId: () => get().activeThreadId,
        });
      } catch (error) {
        set({
          status: { state: "error", binary: "unresolved", message: (error as Error).message },
          busy: false,
          hydrated: true,
          error: (error as Error).message,
        });
      }
    },
    restart: async () => {
      set({ busy: true, error: null, threadHistoryByThread: {} });
      try {
        const status = await roderIpc.restart();
        set({ status, busy: false });
        await get().bootstrap();
      } catch (error) {
        set({ busy: false, error: (error as Error).message });
      }
    },
    newProject: async (params) => {
      set({ error: null });
      try {
        const current = get();
        let createParams = params;
        if (!createParams) {
          const folder = await roderIpc.openWorkspaceFolder(current.selectedWorkspaceCwd || current.status.cwd);
          if (!folder) {
            return;
          }
          createParams = { roots: [{ path: folder }], defaultRootPath: folder };
        }
        const defaultRootPath = createParams.defaultRootPath ?? createParams.roots[0]?.path;
        if (!defaultRootPath) {
          throw new Error("Add at least one workspace folder before creating a project");
        }
        set({ busy: true });
        const created = await roderIpc.createWorkspace({ ...createParams, defaultRootPath });
        set((state) => ({
          workspaces: upsertWorkspace(state.workspaces, created.workspace),
          selectedWorkspaceId: created.workspace.id,
          selectedRootId: created.workspace.defaultRootId,
          selectedWorkspaceCwd: selectedRootForWorkspace(created.workspace)?.path ?? defaultRootPath,
        }));
        const threadId = await createThreadForPrompt(set, get, undefined, { recordHistory: true, clearBusy: true });
        return { threadId, workspaceId: created.workspace.id };
      } catch (error) {
        set({ busy: false, error: (error as Error).message });
      }
    },
    newThread: async () => {
      set({ busy: true, error: null });
      try {
        await startThreadForSelection(set, get);
      } catch (error) {
        set({ busy: false, error: (error as Error).message });
      }
    },
    stageNewThread: (cwd) => {
      set((state) => ({
        activeThreadId: "",
        draftWorktree: null,
        busy: false,
        ...pruneThreadDetailsCache({ ...state, activeThreadId: "" }),
        ...draftComposerControls(state),
        ...workspaceSelectionPatchForCwd(state, cwd),
        error: null,
      }));
    },
  };
}
