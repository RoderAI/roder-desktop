import type { AgentBackendId, RoderModel } from "@/types/roder";

export const BACKEND_IDS: readonly AgentBackendId[] = ["roder", "codex", "claude-code", "pi", "antigravity"];

export type CanonicalModelRef = {
  backend: AgentBackendId;
  provider: string;
  modelId: string;
};

export function isAgentBackendId(value: string): value is AgentBackendId {
  const normalized = value.trim().toLowerCase();
  return (BACKEND_IDS as readonly string[]).includes(normalized);
}

export function normalizeAgentBackendId(value: string | null | undefined): AgentBackendId | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  return isAgentBackendId(normalized) ? normalized : null;
}

export function inferUpstreamProvider(
  backend: AgentBackendId,
  modelProvider: string | undefined,
  modelId: string,
): string {
  const provider = modelProvider?.trim() ?? "";
  if (provider && provider.toLowerCase() !== backend) {
    return provider;
  }
  const slashIndex = modelId.indexOf("/");
  if (slashIndex > 0 && slashIndex < modelId.length - 1) {
    const prefix = modelId.slice(0, slashIndex).trim();
    if (prefix && prefix.toLowerCase() !== backend) {
      return prefix;
    }
  }
  if (backend === "antigravity" || backend === "pi") {
    if (/^gemini(?:[-._]|$)/i.test(modelId)) return "google";
    if (/^claude(?:[-._]|$)/i.test(modelId)) return "anthropic";
    if (/^(?:gpt|o[134])(?:[-._]|$)/i.test(modelId)) return "openai";
  }
  if (backend === "codex") {
    return "openai";
  }
  if (backend === "claude-code") {
    return "anthropic";
  }
  return provider || backend;
}

export function rawModelIdFor(
  model: Pick<RoderModel, "id" | "rawId" | "backend" | "modelProvider" | "upstreamProvider">,
): string {
  if (model.rawId?.trim()) {
    return model.rawId.trim();
  }
  const backend = model.backend ?? "roder";
  const upstream = model.upstreamProvider?.trim();
  if (backend === "pi" && upstream && model.id.startsWith(`${upstream}/`)) {
    return model.id.slice(upstream.length + 1);
  }
  return model.id;
}

export function modelRefFromModel(
  model: Pick<RoderModel, "id" | "rawId" | "backend" | "modelProvider" | "upstreamProvider">,
): CanonicalModelRef {
  const backend: AgentBackendId = model.backend ?? "roder";
  const provider =
    model.upstreamProvider?.trim() ||
    (backend === "roder"
      ? model.modelProvider?.trim() || "roder"
      : inferUpstreamProvider(backend, model.modelProvider, model.id));
  const modelId = rawModelIdFor({ ...model, backend, upstreamProvider: provider });
  return { backend, provider, modelId };
}

/**
 * Parse a canonical 3-part `<backend>/<provider>/<model_id>` model reference.
 * Model IDs may themselves contain `/` (for example `roder/openrouter/anthropic/claude-sonnet-4`).
 * Returns `null` if the string does not have a valid 3-part canonical reference.
 */
export function parseModelRef(input: string): CanonicalModelRef | null {
  const trimmed = input.trim();
  if (!trimmed) {
    return null;
  }
  const parts = trimmed.split("/");
  if (parts.length < 3) {
    return null;
  }
  const backend = normalizeAgentBackendId(parts[0]);
  if (!backend) {
    return null;
  }
  const provider = parts[1]?.trim() ?? "";
  const modelId = parts.slice(2).join("/").trim();
  if (!provider || !modelId) {
    return null;
  }
  return { backend, provider, modelId };
}

export function formatModelRef(
  ref: CanonicalModelRef | Pick<RoderModel, "id" | "rawId" | "backend" | "modelProvider" | "upstreamProvider">,
): string {
  const canonical: CanonicalModelRef = "modelId" in ref ? ref : modelRefFromModel(ref);
  return `${canonical.backend}/${canonical.provider}/${canonical.modelId}`;
}

export function modelRefKey(
  ref: CanonicalModelRef | Pick<RoderModel, "id" | "rawId" | "backend" | "modelProvider" | "upstreamProvider">,
): string {
  const canonical: CanonicalModelRef = "modelId" in ref ? ref : modelRefFromModel(ref);
  return `${canonical.backend.toLowerCase()}/${canonical.provider.toLowerCase()}/${canonical.modelId}`;
}
