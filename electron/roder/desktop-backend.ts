import type { ExternalAgentBackendId } from "../../src/types/roder";
export type { AgentBackendId, ExternalAgentBackendId } from "../../src/types/roder";

export const antigravitySetupSession = "setup:antigravity";
export const codexSetupSession = "setup:codex";

export type ExternalBackendModelRecord = {
  id: string;
  rawId?: string;
  name?: string;
  description?: string;
  backend?: string;
  modelProvider: string;
  upstreamProvider?: string;
  modelRef?: string;
  contextWindow?: number | null;
  defaultReasoningEffort?: string;
  reasoningEfforts?: string[];
  isDefault?: boolean;
};

export type AntigravityModelRecord = ExternalBackendModelRecord;

export function normalizeExternalBackendModels(
  models: ExternalBackendModelRecord[] | undefined,
  backend: ExternalAgentBackendId,
): ExternalBackendModelRecord[] {
  const normalized: ExternalBackendModelRecord[] = [];
  for (const model of models ?? []) {
    if (!model?.id) {
      continue;
    }
    const matches = model.backend ? model.backend === backend : model.modelProvider === backend;
    if (!matches) {
      continue;
    }
    if (backend === "pi" && model.backend === "pi" && model.modelProvider && !model.id.includes("/")) {
      normalized.push({
        ...model,
        id: `${model.modelProvider}/${model.id}`,
        rawId: model.id,
        modelProvider: model.modelProvider,
        backend: "pi",
      });
    } else {
      normalized.push(model);
    }
  }
  return normalized;
}

type BackendClient = {
  start: () => Promise<unknown>;
  request: (method: string, params: object) => Promise<unknown>;
  stop: () => Promise<void>;
};

export async function prepareExternalBackendCatalog<T extends BackendClient>(
  candidate: T,
  backend: ExternalAgentBackendId,
): Promise<{ client: T; models: ExternalBackendModelRecord[] }> {
  try {
    await candidate.start();
    const result = (await candidate.request("model/list", {})) as {
      models?: ExternalBackendModelRecord[];
    };
    const models = normalizeExternalBackendModels(result?.models, backend);
    if (models.length === 0) {
      const label = { codex: "Codex", "claude-code": "Claude Code", antigravity: "Antigravity", pi: "Pi" }[backend];
      throw new Error(`No ${label} models are available for this account.`);
    }
    return { client: candidate, models };
  } catch (error) {
    await candidate.stop();
    throw error;
  }
}

export async function prepareAntigravityCatalog<T extends BackendClient>(
  candidate: T,
): Promise<{ client: T; models: AntigravityModelRecord[] }> {
  return prepareExternalBackendCatalog(candidate, "antigravity");
}

export async function prepareAntigravityBackend<T extends BackendClient>(candidate: T): Promise<T> {
  const { client } = await prepareExternalBackendCatalog(candidate, "antigravity");
  return client;
}

export async function prepareCodexBackend<T extends BackendClient>(candidate: T): Promise<T> {
  const { client } = await prepareExternalBackendCatalog(candidate, "codex");
  return client;
}
