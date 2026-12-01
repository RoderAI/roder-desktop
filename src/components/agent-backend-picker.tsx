import roderAppIcon from "@/assets/roder-app-icon.png";
import { ProviderLogo } from "@/components/provider-logo";
import { HARNESS_ORDER, harnessLabel } from "@/lib/unified-model-picker";
import type { AgentBackendId } from "@/types/roder";

export const BACKEND_ORDER: readonly AgentBackendId[] = HARNESS_ORDER;

export function BackendIcon({ backend }: { backend: AgentBackendId }): React.JSX.Element {
  if (backend === "roder") {
    return <img src={roderAppIcon} alt="" className="size-4 shrink-0 rounded-sm" draggable={false} />;
  }
  return <ProviderLogo provider={backend} />;
}

export function backendDisplayName(backend: AgentBackendId): string {
  return harnessLabel(backend);
}
