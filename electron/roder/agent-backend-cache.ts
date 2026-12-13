import { statSync } from "node:fs";
import {
  normalizeExternalBackendModels,
  type ExternalAgentBackendId,
  type ExternalBackendModelRecord,
} from "./desktop-backend";

export type CachedBackendCatalog = {
  runtimePath: string;
  /** Identity of the Roder binary whose app-server produced the catalog. */
  catalogKey?: string;
  models: ExternalBackendModelRecord[];
};

/**
 * Model metadata such as reasoning efforts comes from Roder's backend mapping,
 * so a cached catalog is only valid for the exact Roder binary that built it.
 */
export function roderBinaryIdentity(path: string): string | null {
  try {
    const stat = statSync(path);
    return `${path}:${stat.size}:${Math.trunc(stat.mtimeMs)}`;
  } catch {
    return null;
  }
}

/** Detects any catalog change, including efforts and defaults, not only model ids. */
export function catalogSignature(models: readonly ExternalBackendModelRecord[]): string {
  return JSON.stringify(models);
}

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
    const catalogKey = (entry as Record<string, unknown>).catalogKey;
    if (typeof runtimePath !== "string" || !runtimePath.trim() || !Array.isArray(rawModels)) {
      continue;
    }
    const models = normalizeExternalBackendModels(rawModels, backend);
    if (models.length === 0) {
      continue;
    }
    result[backend] = { runtimePath, ...(typeof catalogKey === "string" ? { catalogKey } : {}), models };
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
  catalogKey: string | null = null,
): PersistedBackendCatalogs | undefined {
  const result: PersistedBackendCatalogs = {};
  let count = 0;
  for (const backend of backends) {
    const slot = readSlot(backend);
    if (slot.state === "connected" && slot.runtimePath && slot.models.length > 0) {
      result[backend] = {
        runtimePath: slot.runtimePath,
        ...(catalogKey ? { catalogKey } : {}),
        models: slot.models,
      };
      count += 1;
    }
  }
  return count > 0 ? result : undefined;
}
