import type {
  AgentBackendId,
  AgentBackendStatus,
  InferenceRoutingOptionDescriptor,
  ProviderDescriptor,
  RoderModel,
} from "@/types/roder";
import { BACKEND_IDS, formatModelRef, modelRefKey } from "@/lib/model-ref";
import { groupModelsByProvider, isProviderConfigured, providerName } from "@/lib/roder-models";

export type ModelPickerItem =
  | { type: "auto"; option: InferenceRoutingOptionDescriptor }
  | { type: "model"; model: RoderModel; targetBackend?: AgentBackendId }
  | { type: "setup"; model: RoderModel; providerId: string; providerLabel: string };
export type ModelPickerGroup = { id: string; label: string; items: ModelPickerItem[] };

export type CrossBackendModelsInput = {
  activeBackend: AgentBackendId;
  agentBackends?: Partial<Record<AgentBackendId, Pick<AgentBackendStatus, "connected" | "models">>>;
  roderModels?: RoderModel[];
  roderProviders?: ProviderDescriptor[];
};

function providerId(id: string): string {
  const normalized = id.toLowerCase();
  return normalized === "opencode-zen" ? "opencode" : normalized;
}

export function modelProviderReady(model: Pick<RoderModel, "modelProvider">, providers: ProviderDescriptor[]): boolean {
  const provider = providers.find((candidate) => providerId(candidate.id) === providerId(model.modelProvider));
  return !!provider && isProviderConfigured(provider);
}

export function collectOtherBackendModels({
  activeBackend,
  agentBackends,
  roderModels = [],
  roderProviders = [],
}: CrossBackendModelsInput): RoderModel[] {
  const collected: RoderModel[] = [];
  const seen = new Set<string>();

  const pushUnique = (model: RoderModel, backend: AgentBackendId) => {
    const normalized: RoderModel = {
      ...model,
      backend,
      modelRef: model.modelRef || formatModelRef({ ...model, backend }),
    };
    const key = modelRefKey(normalized);
    if (seen.has(key)) return;
    seen.add(key);
    collected.push(normalized);
  };

  if (activeBackend !== "roder") {
    const providerCatalog = new Map(roderProviders.map((provider) => [providerId(provider.id), provider]));
    for (const model of roderModels) {
      if (model.backend && model.backend !== "roder") continue;
      if (providerCatalog.size > 0) {
        const provider = providerCatalog.get(providerId(model.modelProvider));
        if (!provider || providerId(provider.id) === "mock" || !isProviderConfigured(provider)) continue;
      }
      pushUnique(model, "roder");
    }
  }

  for (const backend of BACKEND_IDS) {
    if (backend === "roder" || backend === activeBackend) continue;
    const status = agentBackends?.[backend];
    if (!status?.connected || !Array.isArray(status.models)) continue;
    for (const model of status.models) {
      pushUnique(model, backend);
    }
  }

  return collected;
}

export function buildModelPickerGroups(
  models: RoderModel[],
  providers: ProviderDescriptor[],
  routingOptions: InferenceRoutingOptionDescriptor[],
  crossBackend?: CrossBackendModelsInput,
): ModelPickerGroup[] {
  const catalog = new Map(providers.map((provider) => [providerId(provider.id), provider]));
  const key = (model: RoderModel) => `${providerId(model.modelProvider)}:${model.id}`;
  const knownModels = new Map(models.map((model) => [key(model), model]));
  // Only list models whose provider has credentials configured.
  const selectable: RoderModel[] = [];
  for (const model of knownModels.values()) {
    const provider = catalog.get(providerId(model.modelProvider));
    if (!provider || providerId(provider.id) === "mock") continue;
    if (isProviderConfigured(provider)) selectable.push(model);
  }
  const auto = routingOptions.flatMap((option): ModelPickerItem[] =>
    option.available !== false && modelProviderReady({ modelProvider: option.baseline.provider }, providers)
      ? [{ type: "auto", option }]
      : [],
  );
  const groups: ModelPickerGroup[] = [
    ...(auto.length ? [{ id: "auto-routing", label: "Auto routing", items: auto }] : []),
    ...groupModelsByProvider(selectable).map((group) => ({
      id: `provider:${group.provider}`,
      label: catalog.get(providerId(group.provider))?.name || providerName(group.provider),
      items: group.models.map((model): ModelPickerItem => ({ type: "model", model })),
    })),
  ];

  if (crossBackend) {
    const activeRefs = new Set(selectable.map((model) => modelRefKey(model)));
    const otherModels = collectOtherBackendModels(crossBackend).filter((model) => !activeRefs.has(modelRefKey(model)));
    if (otherModels.length > 0) {
      groups.push({
        id: "other-connected-backends",
        label: "Other connected backends",
        items: otherModels.map((model): ModelPickerItem => ({
          type: "model",
          model,
          targetBackend: model.backend ?? "roder",
        })),
      });
    }
  }

  return groups;
}

export function chooseModelPickerItem(
  item: ModelPickerItem,
  handlers: {
    onChange: (model: string, provider?: string) => void;
    onAutoChange: (id: string) => void;
    onProviderSetup: (provider: string) => void;
    onCrossBackendChange?: (backend: AgentBackendId, model: string, provider?: string) => void;
  },
): void {
  if (item.type === "setup") handlers.onProviderSetup(item.providerId);
  else if (item.type === "auto") handlers.onAutoChange(item.option.id);
  else if (item.targetBackend && handlers.onCrossBackendChange) {
    handlers.onCrossBackendChange(item.targetBackend, item.model.id, item.model.modelProvider);
  } else handlers.onChange(item.model.id, item.model.modelProvider);
}

export function validateProviderSettingsSearch(search: Record<string, unknown>): { setupProvider?: string } {
  return typeof search.setupProvider === "string" && search.setupProvider.trim() && search.setupProvider.length <= 500
    ? { setupProvider: search.setupProvider }
    : {};
}
