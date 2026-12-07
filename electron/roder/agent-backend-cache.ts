import {
  normalizeExternalBackendModels,
  type ExternalAgentBackendId,
  type ExternalBackendModelRecord,
} from "./desktop-backend";

export type CachedBackendCatalog = {
  runtimePath: string;
  models: ExternalBackendModelRecord[];
};

export type PersistedBackendCatalogs = Partial<Record<ExternalAgentBackendId, CachedBackendCatalog>>;

export function parseCachedBackendCatalogs(
  raw: unknown,
  backends: readonly ExternalAgentBackendId[],
): PersistedBackendCatalogs {
  if (!raw || typeof raw !== "object") {
    return {};
  }
  const record = raw as Record<string, unknown>;
  const result: PersistedBackendCatalogs = {};
  for (const backend of backends) {
    const entry = record[backend];
    if (!entry || typeof entry !== "object") {
      continue;
    }
    const runtimePath = (entry as Record<string, unknown>).runtimePath;
    const rawModels = (entry as Record<string, unknown>).models;
    if (typeof runtimePath !== "string" || !runtimePath.trim() || !Array.isArray(rawModels)) {
      continue;
    }
    const models = normalizeExternalBackendModels(rawModels, backend);
    if (models.length === 0) {
      continue;
    }
    result[backend] = { runtimePath, models };
  }
  return result;
}

export function buildPersistedBackendCatalogs(
  backends: readonly ExternalAgentBackendId[],
  readSlot: (backend: ExternalAgentBackendId) => {
    state: string;
    runtimePath: string | null;
    models: ExternalBackendModelRecord[];
  },
): PersistedBackendCatalogs | undefined {
  const result: PersistedBackendCatalogs = {};
  let count = 0;
  for (const backend of backends) {
    const slot = readSlot(backend);
    if (slot.state === "connected" && slot.runtimePath && slot.models.length > 0) {
      result[backend] = { runtimePath: slot.runtimePath, models: slot.models };
      count += 1;
    }
  }
  return count > 0 ? result : undefined;
}
