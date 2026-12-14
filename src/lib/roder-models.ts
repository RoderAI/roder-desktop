import type { ProviderDescriptor, ReasoningEffort, RoderModel } from "@/types/roder";

export function providerConfigured(provider: string, configuredProviders: Set<string> | null): boolean {
  const normalizedProvider = normalizeProviderId(provider);
  if (hiddenProviderIds.has(normalizedProvider)) {
    return false;
  }
  if (!configuredProviders) {
    return true;
  }
  return configuredProviders.has(normalizedProvider);
}

function normalizeProviderId(provider: string | undefined): string {
  return (provider || "roder").toLowerCase();
}

export function configuredModelsFor(models: RoderModel[], providers: ProviderDescriptor[]): RoderModel[] {
  const configuredProviders = configuredProviderIds(providers);
  return models.filter((model) => providerConfigured(model.modelProvider, configuredProviders));
}

export function configuredProviderIds(providers: ProviderDescriptor[]): Set<string> | null {
  if (providers.length === 0) {
    return null;
  }
  const normalizedProviders = providers.filter((provider) => !hiddenProviderIds.has(normalizeProviderId(provider.id)));
  if (normalizedProviders.length === 0) {
    return new Set<string>();
  }
  const configured = new Set(
    normalizedProviders
      .filter(isProviderConfigured)
      .map((provider) => normalizeProviderId(provider.id))
      .filter(Boolean),
  );
  return configured.size > 0 ? configured : new Set<string>();
}

export function isProviderConfigured(provider: ProviderDescriptor): boolean {
  const authType = provider.authType?.toLowerCase() ?? "";
  if (hiddenProviderIds.has(normalizeProviderId(provider.id))) {
    return false;
  }
  if (provider.authenticated) {
    return true;
  }
  return authType === "none" || authType === "local";
}

const hiddenProviderIds = new Set(["mock"]);

export function selectedModelProvider(
  models: RoderModel[],
  selectedModel: string,
  preferredProvider?: string,
): string | undefined {
  return selectedModelRecord(models, selectedModel, preferredProvider)?.modelProvider;
}

/**
 * Find the selected model, exact provider first. External-backend models list the
 * backend (e.g. `antigravity`) as `modelProvider`, while Roder reports their
 * selection by upstream provider (e.g. `google`), so fall back to that.
 */
export function findSelectedModel<T extends Pick<RoderModel, "id" | "modelProvider" | "upstreamProvider">>(
  models: readonly T[],
  selectedModel: string,
  provider: string,
): T | undefined {
  const byId = models.filter((model) => model.id === selectedModel);
  return (
    byId.find((model) => model.modelProvider === provider) ??
    (provider ? byId.find((model) => model.upstreamProvider === provider) : undefined)
  );
}

export function modelKey(model: Pick<RoderModel, "id" | "modelProvider">): string {
  return `${model.modelProvider || "roder"}:${model.id}`;
}

export const modelVisibilityKey = modelKey;

export function modelKeys(models: RoderModel[]): string[] {
  return models.map(modelKey);
}

/** Merge primary (`providers/list`) models with supplementary (`model/list`) live-discovered models without duplicating keys. */
export function mergeModelCatalogs(primary: RoderModel[], supplementary: RoderModel[]): RoderModel[] {
  if (supplementary.length === 0) {
    return primary;
  }
  if (primary.length === 0) {
    return supplementary;
  }
  const seen = new Set(primary.map(modelKey));
  const merged = [...primary];
  for (const model of supplementary) {
    const key = modelKey(model);
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(model);
    }
  }
  return merged;
}

/** Resolve which model keys are visible. `hiddenIds` is a blocklist: empty means all visible. */
export function visibleModelIdsFor(models: RoderModel[], hiddenIds: string[]): string[] {
  const allIds = modelKeys(models);
  if (hiddenIds.length === 0) {
    return allIds;
  }
  const hidden = new Set(hiddenIds.flatMap((id) => visibleModelKeysForId(models, id)));
  return allIds.filter((id) => !hidden.has(id));
}

/** Persist only keys that are still present in the live catalog. */
export function compactHiddenModelIds(models: RoderModel[], hiddenIds: string[]): string[] {
  if (hiddenIds.length === 0) {
    return [];
  }
  const allIds = new Set(modelKeys(models));
  const resolved = new Set(hiddenIds.flatMap((id) => visibleModelKeysForId(models, id)));
  return [...resolved].filter((id) => allIds.has(id));
}

export function visibleModelsFor(models: RoderModel[], hiddenIds: string[]): RoderModel[] {
  const visibleIds = new Set(visibleModelIdsFor(models, hiddenIds));
  return models.filter((model) => visibleIds.has(modelKey(model)));
}

export function groupModelsByProvider<T extends Pick<RoderModel, "modelProvider" | "upstreamProvider">>(
  models: T[],
): Array<{ provider: string; models: T[] }> {
  const groups = new Map<string, T[]>();
  for (const model of models) {
    const provider = model.upstreamProvider || model.modelProvider || "roder";
    groups.set(provider, [...(groups.get(provider) ?? []), model]);
  }
  return [...groups.entries()].map(([provider, groupModels]) => ({ provider, models: groupModels }));
}

export function providerName(provider: string): string {
  if (!provider) {
    return "Roder";
  }
  const lower = provider.toLowerCase();
  if (lower === "openai") {
    return "OpenAI";
  }
  if (lower === "openrouter") {
    return "OpenRouter";
  }
  if (lower === "opencode") {
    return "OpenCode";
  }
  if (lower === "google") {
    return "Google";
  }
  if (lower === "anthropic") {
    return "Anthropic";
  }
  if (lower === "claude-code") {
    return "Claude Code";
  }
  if (lower === "antigravity") {
    return "Antigravity";
  }
  return provider.slice(0, 1).toUpperCase() + provider.slice(1);
}

export function displayModelName(model: Pick<RoderModel, "id" | "name" | "displayName" | "modelProvider">): string {
  const name = model.displayName || model.name || model.id;
  if (model.modelProvider !== "claude-code") {
    return name;
  }
  return name.replace(/^claude\s+code\s+/i, "");
}

export function effectiveSelectedModel(
  models: RoderModel[],
  hiddenModelIds: string[],
  selectedModel: string,
  selectedProvider?: string,
): RoderModel | undefined {
  const visibleModels = visibleModelsFor(models, hiddenModelIds);
  return selectedModelRecord(visibleModels, selectedModel, selectedProvider) ?? visibleModels[0];
}

export function selectedModelRecord(
  models: RoderModel[],
  selectedModel: string,
  selectedProvider?: string,
): RoderModel | undefined {
  return (
    models.find((model) => model.id === selectedModel && model.modelProvider === selectedProvider) ??
    models.find((model) => model.id === selectedModel)
  );
}

// GPT-5.x models are retired from every picker. Dynamically discovered providers (OpenCode, Cursor)
// keep reporting them until a roder release without them is pinned, so the desktop filters them too.
const retiredModelIdPattern = /(?:^|\/)(?:gpt-5(?:[.-]|$)|gpt-6-sol(?:[-:]|$))/i;

export function isRetiredModel(model: Pick<RoderModel, "id">): boolean {
  return retiredModelIdPattern.test(model.id);
}

/** Reasoning efforts the engine advertises for this model, in the engine's order. */
export function reasoningEffortsFor(model: Pick<RoderModel, "reasoningEfforts"> | null | undefined): ReasoningEffort[] {
  return (model?.reasoningEfforts ?? []).filter((effort) => effort.length > 0);
}

/**
 * The effort to send for this model. The engine rejects any effort a model does not advertise
 * ("model X does not support reasoning effort Y"), so an unsupported request is replaced by the
 * model's default. `null` means the model takes no effort, or is not known yet, and the field should
 * be omitted so the engine applies its own default.
 */
export function resolveReasoningEffort(
  model: Pick<RoderModel, "defaultReasoningEffort" | "reasoningEfforts"> | null | undefined,
  requested: string | null | undefined,
): ReasoningEffort | null {
  const efforts = reasoningEffortsFor(model);
  if (efforts.length === 0) {
    return null;
  }
  if (requested && efforts.includes(requested)) {
    return requested;
  }
  if (model?.defaultReasoningEffort && efforts.includes(model.defaultReasoningEffort)) {
    return model.defaultReasoningEffort;
  }
  // Without a usable default, prefer the desktop's usual "medium" over whatever sorts first
  // (which can be "none").
  if (efforts.includes("medium")) {
    return "medium";
  }
  return efforts[0] ?? null;
}

function visibleModelKeysForId(models: RoderModel[], id: string): string[] {
  const explicitMatch = models.find((model) => modelKey(model) === id);
  if (explicitMatch) {
    return [modelKey(explicitMatch)];
  }
  return models.flatMap((model) => (model.id === id ? [modelKey(model)] : []));
}
