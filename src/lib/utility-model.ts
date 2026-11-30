import { modelKey } from "@/lib/roder-models";
import type { RoderModel } from "@/types/roder";

const backendOnlyProviders = new Set(["antigravity", "claude-code", "mock", "roder"]);

export function utilityModels(models: readonly RoderModel[]): RoderModel[] {
  return models.filter((model) => model.modelProvider && !backendOnlyProviders.has(model.modelProvider));
}

export function resolveUtilityModel(
  models: readonly RoderModel[],
  preference: string,
  conversationProvider?: string,
): RoderModel | undefined {
  if (preference === "off") return undefined;
  const available = utilityModels(models);
  if (preference !== "auto") return available.find((model) => modelKey(model) === preference);

  // Automatic never silently bills a flagship model. Match known small model
  // families from the configured catalog rather than hardcoding version IDs.
  const lightweight = available.filter((model) =>
    /(?:^|[-_/.\s])(?:haiku|luna|mini|nano|flash|small|lite)(?:$|[-_/.\s])/i.test(model.id),
  );
  return lightweight.find((model) => model.modelProvider === conversationProvider) ?? lightweight[0];
}
