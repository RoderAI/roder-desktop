import { roderIpc } from "@/lib/roder-ipc";
import { FAST_MODE_SERVICE_TIER, isFastModeTier } from "@/lib/unified-model-picker";
import {
  compactHiddenModelIds,
  effectiveSelectedModel,
  modelKey,
  selectedModelProvider,
  visibleModelsFor,
} from "@/lib/roder-models";
import {
  defaultModelForBackend,
  modelsForBackend,
  normalizePolicyMode,
  normalizeReasoningEffort,
  reasoningForModel,
} from "./helpers";
import {
  applyLiveModelSelection,
  applyProviderCatalog,
  applySelectedModelState,
  autoSelection,
  concreteSelection,
  configuredAutoOptionId,
  manualSelection,
  modelSelectChoice,
  selectedComposerPreferencePatch,
  setThreadControls,
  updateActiveThreadControls,
} from "./model-helpers";
import type { RoderStore, RoderStoreGet, RoderStoreSet } from "./types";

type ModelAndBackendActions = Pick<
  RoderStore,
  | "setDefaultModel"
  | "setDefaultAutoModel"
  | "setDefaultReasoning"
  | "setDefaultPolicyMode"
  | "setSelectedModel"
  | "setSelectedAutoModel"
  | "setSelectedReasoning"
  | "setSelectedPolicyMode"
  | "setAgentSwarmMode"
  | "setFastMode"
  | "saveDefaults"
  | "selectDefaultModel"
  | "setModelVisibility"
  | "setUtilityModel"
  | "resetVisibleModels"
  | "refreshProviders"
  | "configureProvider"
  | "applyAgentBackends"
  | "selectAgentBackend"
  | "connectAgentBackend"
  | "logoutAgentBackend"
  | "applyBackendSetup"
  | "startBackendSetup"
  | "submitBackendSetupCode"
  | "cancelBackendSetup"
>;

const fastModeRequests = new Map<string, number>();

export function createModelAndBackendActions(set: RoderStoreSet, get: RoderStoreGet): ModelAndBackendActions {
  return {
    setDefaultModel: (defaultModel, defaultModelProvider) =>
      set((state) => ({
        defaultModel,
        defaultModelProvider:
          defaultModelProvider ??
          selectedModelProvider(state.models, defaultModel, state.defaultModelProvider) ??
          state.defaultModelProvider,
        defaultSelectionMode: manualSelection(
          defaultModelProvider ??
            selectedModelProvider(state.models, defaultModel, state.defaultModelProvider) ??
            state.defaultModelProvider,
          defaultModel,
          state.defaultReasoning,
        ),
      })),
    setDefaultAutoModel: (optionId) =>
      set((state) => {
        const option = state.routingOptions.find((candidate) => candidate.id === optionId);
        if (!option) {
          return {};
        }
        return {
          defaultModel: option.baseline.model,
          defaultModelProvider: option.baseline.provider,
          defaultSelectionMode: autoSelection(option),
        };
      }),
    setDefaultReasoning: (defaultReasoning) => set({ defaultReasoning }),
    setDefaultPolicyMode: (defaultPolicyMode) => {
      const mode = normalizePolicyMode(defaultPolicyMode);
      set({ pendingDefaultPolicyMode: mode, error: null });
    },
    setSelectedModel: async (selectedModel, selectedModelProviderOverride) => {
      const initialState = get();
      const availableModels =
        initialState.activeBackend === "roder"
          ? initialState.models
          : modelsForBackend(initialState, initialState.activeBackend);
      const selectedProvider =
        selectedModelProviderOverride ??
        selectedModelProvider(availableModels, selectedModel, initialState.selectedModelProvider) ??
        (initialState.activeBackend === "roder" ? initialState.selectedModelProvider : initialState.activeBackend);
      const nextReasoning =
        reasoningForModel(availableModels, selectedProvider, selectedModel, initialState.selectedReasoning) ??
        initialState.selectedReasoning;
      const selectionMode = manualSelection(selectedProvider, selectedModel, nextReasoning);
      applySelectedModelState(set, selectedModel, selectedProvider, selectionMode, nextReasoning);
      await applyLiveModelSelection(set, get, selectionMode);
    },
    setSelectedAutoModel: async (optionId) => {
      const option = get().routingOptions.find((candidate) => candidate.id === optionId);
      if (!option) {
        return;
      }
      const selectionMode = autoSelection(option);
      applySelectedModelState(set, option.baseline.model, option.baseline.provider, selectionMode);
      await applyLiveModelSelection(set, get, selectionMode);
    },
    setModelVisibility: (modelId, visible) =>
      set((state) => {
        const currentHidden = new Set(compactHiddenModelIds(state.models, state.hiddenModelIds));
        const targetKeys = state.models.flatMap((model) =>
          modelKey(model) === modelId || model.id === modelId ? [modelKey(model)] : [],
        );
        const keysToUpdate = targetKeys.length > 0 ? targetKeys : [modelId];
        if (visible) {
          for (const key of keysToUpdate) {
            currentHidden.delete(key);
          }
        } else {
          for (const key of keysToUpdate) {
            currentHidden.add(key);
          }
        }
        const nextVisibleModels = visibleModelsFor(state.models, [...currentHidden]);
        if (nextVisibleModels.length === 0) {
          return {};
        }
        const selectedVisible = nextVisibleModels.some(
          (model) => model.id === state.selectedModel && model.modelProvider === state.selectedModelProvider,
        );
        const nextSelectedModel = nextVisibleModels[0];
        const selectedModel = selectedVisible ? state.selectedModel : (nextSelectedModel?.id ?? state.selectedModel);
        const selectedModelProviderValue = selectedVisible
          ? state.selectedModelProvider
          : (nextSelectedModel?.modelProvider ??
            selectedModelProvider(state.models, selectedModel, state.selectedModelProvider) ??
            state.selectedModelProvider);
        return {
          hiddenModelIds: compactHiddenModelIds(state.models, [...currentHidden]),
          selectedModel,
          selectedModelProvider: selectedModelProviderValue,
        };
      }),
    resetVisibleModels: () => set({ hiddenModelIds: [] }),
    setUtilityModel: (utilityModel) => set({ utilityModel }),
    refreshProviders: async () => {
      const [providerResult, modelResult] = await Promise.all([
        roderIpc.listProviders(),
        roderIpc.listModels().catch(() => ({ models: [] })),
      ]);
      const listedModels = Array.isArray(modelResult?.models) ? modelResult.models : [];
      set((state) => applyProviderCatalog(state, providerResult, listedModels));
    },
    configureProvider: async (provider, apiKey) => {
      set({ error: null });
      await roderIpc.configureProvider(provider, apiKey);
      await get().refreshProviders();
    },
    applyAgentBackends: (snapshot) =>
      set((state) => {
        const nextBackends = snapshot.backends;
        const activeBackend = state.activeThreadId ? state.activeBackend : snapshot.activeBackend;
        const nextState = { ...state, activeBackend, agentBackends: nextBackends };
        if (activeBackend !== "roder") {
          const backendModels = modelsForBackend(nextState, activeBackend);
          const keepsCurrent = backendModels.some((model) => model.id === state.selectedModel);
          if (!keepsCurrent && backendModels.length > 0) {
            const chosen = defaultModelForBackend(nextState, activeBackend);
            if (chosen) {
              const reasoning = normalizeReasoningEffort(chosen.defaultReasoningEffort || state.selectedReasoning);
              return {
                activeBackend,
                agentBackends: nextBackends,
                selectedModel: chosen.id,
                selectedModelProvider: chosen.modelProvider || activeBackend,
                selectedSelectionMode: manualSelection(chosen.modelProvider || activeBackend, chosen.id, reasoning),
                selectedReasoning: reasoning,
              };
            }
          }
        }
        return {
          activeBackend,
          agentBackends: nextBackends,
        };
      }),
    selectAgentBackend: async (backend) => {
      set({ error: null });
      const snapshot = await roderIpc.selectAgentBackend(backend);
      set((state) => {
        const nextState = { ...state, activeBackend: snapshot.activeBackend, agentBackends: snapshot.backends };
        const chosen = defaultModelForBackend(nextState, snapshot.activeBackend);
        if (!chosen) {
          return {
            activeBackend: snapshot.activeBackend,
            agentBackends: snapshot.backends,
            error: null,
          };
        }
        const provider =
          chosen.modelProvider ||
          (snapshot.activeBackend === "roder" ? state.defaultModelProvider : snapshot.activeBackend);
        const reasoning = normalizeReasoningEffort(chosen.defaultReasoningEffort || state.selectedReasoning);
        const selectionMode = manualSelection(provider, chosen.id, reasoning);
        return {
          activeBackend: snapshot.activeBackend,
          agentBackends: snapshot.backends,
          selectedModel: chosen.id,
          selectedModelProvider: provider,
          selectedSelectionMode: selectionMode,
          selectedReasoning: reasoning,
          error: null,
        };
      });
      return snapshot;
    },
    connectAgentBackend: async (backend, options) => {
      set({ error: null });
      const snapshot = await roderIpc.connectAgentBackend(backend, options);
      get().applyAgentBackends(snapshot);
      await get().refreshProviders();
      return snapshot;
    },
    logoutAgentBackend: async (backend) => {
      set({ error: null });
      const snapshot = await roderIpc.logoutAgentBackend(backend);
      get().applyAgentBackends(snapshot);
      await get().refreshProviders();
      return snapshot;
    },
    applyBackendSetup: (backendSetup) => set({ backendSetup }),
    startBackendSetup: async (backend, options) => {
      const next = await roderIpc.startBackendSetup(backend, options);
      set({ backendSetup: next });
      return next;
    },
    submitBackendSetupCode: async (code) => {
      const next = await roderIpc.submitBackendSetupCode(code);
      set({ backendSetup: next });
      return next;
    },
    cancelBackendSetup: async () => {
      const next = await roderIpc.cancelBackendSetup();
      set({ backendSetup: next });
      return next;
    },
    setSelectedReasoning: (selectedReasoning) =>
      set((state) => ({
        selectedReasoning,
        ...selectedComposerPreferencePatch(state, { reasoning: selectedReasoning }),
      })),
    setAgentSwarmMode: async (enabled) => {
      const state = get();
      const activeThreadId = state.activeThreadId;
      const previousEnabled = state.agentSwarmMode;
      set((current) => ({
        agentSwarmMode: enabled,
        threadControlsByThread: updateActiveThreadControls(current, { agentSwarmMode: enabled }),
        error: null,
      }));
      try {
        const result = await roderIpc.setThreadAgentSwarmMode(enabled, activeThreadId || undefined);
        const applied = Boolean(result.enabled);
        set((current) => ({
          agentSwarmMode: applied,
          agentSwarmModeAvailable: true,
          threadControlsByThread: updateActiveThreadControls(current, { agentSwarmMode: applied }),
          error: null,
        }));
      } catch (error) {
        set((current) => ({
          agentSwarmMode: previousEnabled,
          threadControlsByThread: updateActiveThreadControls(current, { agentSwarmMode: previousEnabled }),
          error: (error as Error).message,
        }));
      }
    },
    setFastMode: async (enabled) => {
      const { activeThreadId, fastMode: previous } = get();
      set((state) => ({
        fastMode: enabled,
        ...selectedComposerPreferencePatch(state, { fastMode: enabled }),
        error: null,
      }));
      // A draft has no thread yet; its Fast mode is sent with thread/start.
      if (!activeThreadId) {
        return;
      }
      // The user may have switched threads while the request was in flight; settle the toggled one.
      const settle = (state: RoderStore, fastMode: boolean): Partial<RoderStore> => {
        const controls = state.threadControlsByThread[activeThreadId];
        return {
          ...(state.activeThreadId === activeThreadId ? { fastMode } : {}),
          ...(controls
            ? {
                threadControlsByThread: setThreadControls(state.threadControlsByThread, activeThreadId, {
                  ...controls,
                  fastMode,
                }),
              }
            : {}),
        };
      };
      const request = (fastModeRequests.get(activeThreadId) ?? 0) + 1;
      fastModeRequests.set(activeThreadId, request);
      // A newer toggle on this thread supersedes this response; only the latest request settles the state.
      const latest = () => fastModeRequests.get(activeThreadId) === request;
      try {
        const result = await roderIpc.setThreadServiceTier(activeThreadId, enabled ? FAST_MODE_SERVICE_TIER : null);
        const applied = isFastModeTier(result.serviceTier);
        if (latest() && applied !== enabled) {
          set((state) => settle(state, applied));
        }
      } catch (error) {
        if (!latest()) return;
        set((state) => ({
          ...settle(state, previous),
          ...(state.activeThreadId === activeThreadId ? { error: (error as Error).message } : {}),
        }));
      }
    },
    setSelectedPolicyMode: async (selectedPolicyMode) => {
      const initial = get();
      const { activeThreadId, selectedPolicyMode: previousMode } = initial;
      const preference = selectedPolicyMode === null ? undefined : normalizePolicyMode(selectedPolicyMode);
      const previousPreference = activeThreadId
        ? initial.threadControlsByThread[activeThreadId]?.policyMode
        : initial.draftComposerPreferences.policyMode;
      const mode = preference ?? initial.defaultPolicyMode;
      set((state) => ({
        selectedPolicyMode: mode,
        ...selectedComposerPreferencePatch(state, { policyMode: preference }),
        error: null,
      }));
      // A draft has no live thread. For a live thread, reselecting the mode
      // also reapplies it so the engine can reevaluate pending approvals.
      if (!activeThreadId) {
        return;
      }
      try {
        const result = await roderIpc.setThreadMode(mode, "desktop permission selector", activeThreadId);
        const appliedMode = normalizePolicyMode(result.mode || mode);
        set((state) =>
          state.threadControlsByThread[activeThreadId]?.policyMode === preference
            ? {
                ...(state.activeThreadId === activeThreadId ? { selectedPolicyMode: appliedMode } : {}),
                threadControlsByThread: setThreadControls(state.threadControlsByThread, activeThreadId, {
                  ...state.threadControlsByThread[activeThreadId],
                  policyMode: preference === undefined ? undefined : appliedMode,
                }),
              }
            : {},
        );
      } catch (error) {
        set((state) =>
          state.threadControlsByThread[activeThreadId]?.policyMode === preference
            ? {
                ...(state.activeThreadId === activeThreadId
                  ? { selectedPolicyMode: previousMode, error: (error as Error).message }
                  : {}),
                threadControlsByThread: setThreadControls(state.threadControlsByThread, activeThreadId, {
                  ...state.threadControlsByThread[activeThreadId],
                  policyMode: previousPreference,
                }),
              }
            : {},
        );
      }
    },
    saveDefaults: async () => {
      const state = get();
      const requestedMode = state.pendingDefaultPolicyMode ?? state.defaultPolicyMode;
      const model = effectiveSelectedModel(
        state.models,
        state.hiddenModelIds,
        state.defaultModel,
        state.defaultModelProvider,
      );
      const selectionMode = state.defaultSelectionMode;
      const concrete = concreteSelection(selectionMode);
      const selectedModel = model?.id ?? concrete.model ?? state.defaultModel;
      const selectedProvider =
        model?.modelProvider ??
        concrete.provider ??
        selectedModelProvider(state.models, selectedModel, state.defaultModelProvider);
      set({ error: null });
      const [selection, mode] = await Promise.all([
        (selectedModel && selectedProvider) || configuredAutoOptionId(selectionMode)
          ? roderIpc.selectModel(modelSelectChoice(selectionMode, state.defaultReasoning, state.models))
          : null,
        roderIpc.setDefaultMode(requestedMode),
      ]);

      set((current) => {
        const defaultPolicyMode = normalizePolicyMode(mode.default_mode || requestedMode);
        const defaultReasoning = normalizeReasoningEffort(selection?.reasoning || state.defaultReasoning);
        const preference = current.activeThreadId
          ? current.threadControlsByThread[current.activeThreadId]?.policyMode
          : current.draftComposerPreferences.policyMode;
        return {
          ...(selection
            ? {
                defaultModel: selection.model || selectedModel,
                defaultModelProvider: selection.provider || selectedProvider,
                defaultSelectionMode: selection.selectionMode,
                defaultReasoning,
              }
            : {}),
          defaultPolicyMode,
          pendingDefaultPolicyMode:
            current.pendingDefaultPolicyMode === state.pendingDefaultPolicyMode
              ? null
              : current.pendingDefaultPolicyMode,
          selectedPolicyMode: preference ?? defaultPolicyMode,
          ...(!current.activeThreadId && selection && !current.draftComposerPreferences.reasoning
            ? { selectedReasoning: defaultReasoning }
            : {}),
        };
      });
    },
    selectDefaultModel: async (defaultModel, defaultModelProvider) => {
      const state = get();
      const reasoning =
        reasoningForModel(state.models, defaultModelProvider, defaultModel, state.defaultReasoning) ??
        state.defaultReasoning;
      const selectionMode = manualSelection(defaultModelProvider, defaultModel, reasoning);
      set({ error: null });
      const result = await roderIpc.selectModel(modelSelectChoice(selectionMode, reasoning, state.models));
      const savedReasoning = normalizeReasoningEffort(result.reasoning || reasoning);
      set((current) => ({
        defaultModel: result.model || defaultModel,
        defaultModelProvider: result.provider || defaultModelProvider,
        defaultSelectionMode: result.selectionMode,
        defaultReasoning: savedReasoning,
        ...(current.activeThreadId
          ? {}
          : {
              selectedModel: result.model || defaultModel,
              selectedModelProvider: result.provider || defaultModelProvider,
              selectedSelectionMode: result.selectionMode,
              selectedReasoning: savedReasoning,
            }),
      }));
    },
  };
}
