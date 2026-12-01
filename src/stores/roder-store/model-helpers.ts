import { roderIpc } from "@/lib/roder-ipc";
import { isFastModeTier } from "@/lib/unified-model-picker";
import {
  compactHiddenModelIds,
  configuredModelsFor,
  displayModelName,
  isRetiredModel,
  mergeModelCatalogs,
  visibleModelsFor,
} from "@/lib/roder-models";
import type {
  AgentBackendId,
  AgentBackendsSnapshot,
  InferenceRoutingOptionDescriptor,
  ModelSelectChoice,
  ModelSelectionMode,
  ProviderDescriptor,
  ProvidersListResult,
  ReasoningEffort,
  RoderModel,
  RoderThread,
} from "@/types/roder";
import {
  modelsForBackend,
  normalizeReasoningEffort,
  reasoningForModel,
  threadBackendFor,
  threadForState,
} from "./helpers";
import {
  initialAgentBackends,
  type RoderStore,
  type RoderStoreGet,
  type RoderStoreSet,
  type ThreadControlState,
} from "./types";

export function threadComposerControls(state: RoderStore, threadId: string, thread?: RoderThread) {
  const saved = state.threadControlsByThread[threadId];
  const model = thread?.model || state.defaultModel;
  const provider = thread?.modelProvider || state.defaultModelProvider;
  return {
    selectedModel: saved?.model || model,
    selectedModelProvider: saved?.modelProvider || provider,
    selectedSelectionMode:
      saved?.selectionMode ??
      thread?.selectionMode ??
      (thread ? manualSelection(provider, model, state.defaultReasoning) : state.defaultSelectionMode),
    agentSwarmMode: saved?.agentSwarmMode ?? state.defaultAgentSwarmMode,
    fastMode: saved?.fastMode ?? isFastModeTier(thread?.serviceTier),
    selectedReasoning:
      saved?.reasoning ??
      (thread?.selectionMode?.reasoning
        ? normalizeReasoningEffort(thread.selectionMode.reasoning)
        : state.defaultReasoning),
    selectedPolicyMode: saved?.policyMode ?? state.defaultPolicyMode,
  };
}

export function draftComposerControls(state: RoderStore) {
  return {
    agentSwarmMode: state.defaultAgentSwarmMode,
    fastMode: state.draftComposerPreferences.fastMode ?? false,
    selectedReasoning: state.draftComposerPreferences.reasoning ?? state.defaultReasoning,
    selectedPolicyMode: state.draftComposerPreferences.policyMode ?? state.defaultPolicyMode,
  };
}

export function selectedComposerPreferencePatch(
  state: RoderStore,
  patch: RoderStore["draftComposerPreferences"],
): Partial<RoderStore> {
  return state.activeThreadId
    ? { threadControlsByThread: updateActiveThreadControls(state, patch) }
    : { draftComposerPreferences: { ...state.draftComposerPreferences, ...patch } };
}

export function setThreadControls(
  controlsByThread: Record<string, ThreadControlState>,
  threadId: string,
  controls: ThreadControlState,
): Record<string, ThreadControlState> {
  return {
    ...controlsByThread,
    [threadId]: controls,
  };
}

export function updateActiveThreadControls(
  state: RoderStore,
  patch: Partial<ThreadControlState>,
): Record<string, ThreadControlState> {
  if (!state.activeThreadId) {
    return state.threadControlsByThread;
  }
  const currentControls = state.threadControlsByThread[state.activeThreadId] ?? {
    model: state.selectedModel,
    modelProvider: state.selectedModelProvider,
    reasoning: state.selectedReasoning,
    agentSwarmMode: state.agentSwarmMode,
    fastMode: state.fastMode,
    selectionMode: state.selectedSelectionMode,
  };
  return setThreadControls(state.threadControlsByThread, state.activeThreadId, {
    ...currentControls,
    ...patch,
  });
}

export function removeThreadControls(
  controlsByThread: Record<string, ThreadControlState>,
  threadId: string,
): Record<string, ThreadControlState> {
  const { [threadId]: _removed, ...remaining } = controlsByThread;
  return remaining;
}

export function manualSelection(provider: string, model: string, reasoning?: string | null): ModelSelectionMode {
  return {
    type: "manual",
    provider,
    model,
    reasoning: reasoning ?? null,
  };
}

export function autoSelection(option: InferenceRoutingOptionDescriptor): ModelSelectionMode {
  return {
    type: "auto",
    optionId: option.id,
    routerId: option.routerId,
    label: option.label,
    baseline: option.baseline,
    profile: option.profile ?? null,
    reasoning: option.reasoning ?? null,
  };
}

export function concreteSelection(selectionMode: ModelSelectionMode): { provider: string; model: string } {
  if (selectionMode.type === "auto") {
    return {
      provider: selectionMode.baseline?.provider ?? "",
      model: selectionMode.baseline?.model ?? "",
    };
  }
  return {
    provider: selectionMode.provider,
    model: selectionMode.model,
  };
}

export function configuredAutoOptionId(selectionMode: ModelSelectionMode): string | null {
  const optionId = selectionMode.type === "auto" ? selectionMode.optionId : null;
  return typeof optionId === "string" && optionId !== "" ? optionId : null;
}

// `reasoning` is the user's current choice. It wins over the effort stored in selectionMode, which can
// be stale (saving defaults after changing the effort used to send the old one).
export function modelSelectChoice(
  selectionMode: ModelSelectionMode,
  reasoning: ReasoningEffort,
  models: RoderModel[],
): ModelSelectChoice {
  const optionId = configuredAutoOptionId(selectionMode);
  if (selectionMode.type === "auto" && optionId) {
    return {
      type: "auto",
      optionId,
    };
  }
  if (selectionMode.type === "auto") {
    const baselineProvider = selectionMode.baseline?.provider ?? "";
    const baselineModel = selectionMode.baseline?.model ?? "";
    return {
      type: "manual",
      provider: baselineProvider,
      model: baselineModel,
      reasoning: reasoningForModel(models, baselineProvider, baselineModel, reasoning) ?? undefined,
    };
  }
  return {
    type: "manual",
    provider: selectionMode.provider,
    model: selectionMode.model,
    reasoning: reasoningForModel(models, selectionMode.provider, selectionMode.model, reasoning) ?? undefined,
  };
}

export function applySelectedModelState(
  set: RoderStoreSet,
  selectedModel: string,
  selectedModelProviderValue: string,
  selectedSelectionMode: ModelSelectionMode,
  selectedReasoning?: ReasoningEffort,
): void {
  set((state) => ({
    selectedModel,
    selectedModelProvider: selectedModelProviderValue,
    selectedSelectionMode,
    ...(selectedReasoning === undefined ? {} : { selectedReasoning }),
    threadControlsByThread: updateActiveThreadControls(state, {
      model: selectedModel,
      modelProvider: selectedModelProviderValue,
      selectionMode: selectedSelectionMode,
      ...(selectedReasoning === undefined ? {} : { reasoning: selectedReasoning }),
    }),
  }));
}

export async function applyLiveModelSelection(
  set: RoderStoreSet,
  get: RoderStoreGet,
  selectionMode: ModelSelectionMode,
): Promise<void> {
  const state = get();
  const threadId = state.activeThreadId;
  const submitted = state.threadControlsByThread[threadId];
  const targetBackend: AgentBackendId =
    state.activeBackend !== "roder"
      ? state.activeBackend
      : selectionMode.type === "manual" && selectionMode.provider === "antigravity"
        ? "antigravity"
        : "roder";
  if (!threadId && targetBackend === "roder") {
    return;
  }
  const activeThread = threadForState(state, threadId);
  const switchingBackend = Boolean(activeThread) && threadBackendFor(activeThread) !== targetBackend;
  const availableModels = targetBackend === "roder" ? state.models : modelsForBackend(state, targetBackend);
  try {
    const result = await roderIpc.selectModel(
      modelSelectChoice(selectionMode, state.selectedReasoning, availableModels),
      switchingBackend || !threadId ? undefined : threadId,
      targetBackend === "roder" ? undefined : targetBackend,
    );
    set((current) => {
      if (!threadId) {
        return !current.activeThreadId && current.selectedSelectionMode === selectionMode
          ? {
              selectedModel: result.model || current.selectedModel,
              selectedModelProvider: result.provider || current.selectedModelProvider,
              selectedSelectionMode: result.selectionMode,
              selectedReasoning: normalizeReasoningEffort(result.reasoning || current.selectedReasoning),
              error: null,
            }
          : {};
      }
      const saved = current.threadControlsByThread[threadId];
      if (!saved || saved.selectionMode !== selectionMode) return {};
      const updated = {
        ...saved,
        model: result.model || saved.model,
        modelProvider: result.provider || saved.modelProvider,
        reasoning:
          saved.reasoning !== submitted?.reasoning
            ? saved.reasoning
            : normalizeReasoningEffort(result.reasoning || saved.reasoning),
        selectionMode: result.selectionMode,
      };
      return {
        threadControlsByThread: setThreadControls(current.threadControlsByThread, threadId, updated),
        ...(current.activeThreadId === threadId
          ? {
              selectedModel: updated.model,
              selectedModelProvider: updated.modelProvider,
              selectedSelectionMode: updated.selectionMode,
              selectedReasoning: updated.reasoning,
              error: null,
            }
          : {}),
      };
    });
  } catch (error) {
    set((current) =>
      current.activeThreadId === threadId &&
      (threadId ? current.threadControlsByThread[threadId]?.selectionMode : current.selectedSelectionMode) ===
        selectionMode
        ? { error: (error as Error).message }
        : {},
    );
  }
}

export async function readAgentBackendsForBootstrap(): Promise<AgentBackendsSnapshot> {
  try {
    if (typeof window.roderDesktop?.agentBackendsSnapshot !== "function") {
      return { activeBackend: "roder", backends: initialAgentBackends };
    }
    return await roderIpc.agentBackendsSnapshot();
  } catch {
    return { activeBackend: "roder", backends: initialAgentBackends };
  }
}

export async function listProvidersForBootstrap(): Promise<ProvidersListResult> {
  try {
    return await roderIpc.listProviders();
  } catch {
    return {
      active_provider: "",
      active_model: "",
      active_reasoning: "",
      providers: [],
      routingOptions: [],
      selectionMode: null,
    };
  }
}

export function modelsFromProviders(providers: ProviderDescriptor[]): RoderModel[] {
  return providers.flatMap((provider) =>
    (provider.models ?? []).map((model) =>
      normalizeModelRecord({
        id: model.id,
        name: model.name || model.id,
        description: model.description ?? undefined,
        modelProvider: provider.id,
        defaultReasoningEffort: model.defaultReasoningEffort,
        reasoningEfforts: model.reasoningEfforts,
        isDefault: model.isDefault,
      }),
    ),
  );
}

export function normalizeModelRecords(models: RoderModel[]): RoderModel[] {
  return models.filter((model) => !isRetiredModel(model)).map(normalizeModelRecord);
}

function normalizeModelRecord(model: RoderModel): RoderModel {
  const normalizedModel = {
    ...model,
    name: model.name || model.id,
  };
  return {
    ...normalizedModel,
    displayName: displayModelName(normalizedModel),
  };
}

export function applyProviderCatalog(
  state: RoderStore,
  providerResult: { providers?: ProviderDescriptor[]; routingOptions?: InferenceRoutingOptionDescriptor[] },
  listedModels: RoderModel[] = [],
): Partial<RoderStore> {
  const providers = providerResult.providers ?? [];
  const providerModels = modelsFromProviders(providers);
  const normalizedListed = normalizeModelRecords(listedModels);
  const fallbackModels = normalizeModelRecords(state.models);
  const combined = mergeModelCatalogs(providerModels, normalizedListed);
  const models = configuredModelsFor(combined.length > 0 ? combined : fallbackModels, providers).filter(
    (model) => !isRetiredModel(model),
  );
  const hiddenModelIds = compactHiddenModelIds(models, state.hiddenModelIds);
  const visibleModels = visibleModelsFor(models, hiddenModelIds);
  const defaultModelRecord = selectedModelRecordOrDefault(
    visibleModels,
    state.defaultModel,
    state.defaultModelProvider,
  );
  const selectedModelRecord = selectedModelRecordOrDefault(
    visibleModels,
    state.selectedModel,
    state.selectedModelProvider,
  );

  return {
    providers,
    routingOptions: providerResult.routingOptions ?? state.routingOptions,
    models,
    hiddenModelIds,
    defaultModel: defaultModelRecord?.id ?? state.defaultModel,
    defaultModelProvider: defaultModelRecord?.modelProvider ?? state.defaultModelProvider,
    selectedModel: selectedModelRecord?.id ?? defaultModelRecord?.id ?? state.selectedModel,
    selectedModelProvider:
      selectedModelRecord?.modelProvider ?? defaultModelRecord?.modelProvider ?? state.selectedModelProvider,
  };
}

function selectedModelRecordOrDefault(
  models: RoderModel[],
  modelId: string,
  providerId: string,
): RoderModel | undefined {
  return (
    models.find((model) => model.id === modelId && model.modelProvider === providerId) ??
    models.find((model) => model.id === modelId) ??
    models.find((model) => model.isDefault) ??
    models[0]
  );
}
