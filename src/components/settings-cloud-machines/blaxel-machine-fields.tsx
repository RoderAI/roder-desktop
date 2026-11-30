import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { BlaxelSandboxSummary, BlaxelWorkspaceInfo } from "@/lib/cloud-machines";
import { cn } from "@/lib/utils";
import { fieldClass } from "./machine-config";

type BlaxelMachineFieldsProps = {
  formId: string;
  blaxelMode: "existing" | "create";
  blaxelConnected: boolean;
  loadingSandboxes: boolean;
  blaxelSandboxes: BlaxelSandboxSummary[];
  blaxelWorkspaces: BlaxelWorkspaceInfo[];
  effectiveBlaxelWorkspace: string;
  selectedSandboxName: string;
  newSandboxName: string;
  newSandboxImage: string;
  newSandboxMemory: string;
  blaxelTailscaleEnabled: boolean;
  tailscaleConfigured: boolean;
  onRefreshBlaxelSandboxes?: (workspace?: string) => Promise<void>;
  onChangeMode: (mode: "existing" | "create") => void;
  onSelectExistingSandbox: (sandboxName: string) => void;
  onChangeManualSandboxName: (sandboxName: string) => void;
  onChangeNewSandboxName: (next: string) => void;
  onChangeNewSandboxImage: (next: string) => void;
  onChangeNewSandboxMemory: (next: string) => void;
  onToggleTailscale: (enabled: boolean) => void;
};

export function BlaxelMachineFields({
  formId,
  blaxelMode,
  blaxelConnected,
  loadingSandboxes,
  blaxelSandboxes,
  blaxelWorkspaces,
  effectiveBlaxelWorkspace,
  selectedSandboxName,
  newSandboxName,
  newSandboxImage,
  newSandboxMemory,
  blaxelTailscaleEnabled,
  tailscaleConfigured,
  onRefreshBlaxelSandboxes,
  onChangeMode,
  onSelectExistingSandbox,
  onChangeManualSandboxName,
  onChangeNewSandboxName,
  onChangeNewSandboxImage,
  onChangeNewSandboxMemory,
  onToggleTailscale,
}: BlaxelMachineFieldsProps): React.JSX.Element {
  return (
    <div className="space-y-3 rounded-xl bg-muted/30 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg bg-background p-0.5 ring-1 ring-border/70">
          <button
            type="button"
            className={cn(
              "rounded-md px-2.5 py-1 text-sm font-medium transition-colors",
              blaxelMode === "existing" ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => onChangeMode("existing")}
          >
            Existing sandbox
          </button>
          <button
            type="button"
            className={cn(
              "rounded-md px-2.5 py-1 text-sm font-medium transition-colors",
              blaxelMode === "create" ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => onChangeMode("create")}
          >
            Create new sandbox
          </button>
        </div>
        {blaxelConnected && onRefreshBlaxelSandboxes && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={loadingSandboxes}
            onClick={() => void onRefreshBlaxelSandboxes(effectiveBlaxelWorkspace || undefined)}
          >
            <RefreshCw className={cn("size-3.5", loadingSandboxes && "animate-spin")} />
            {loadingSandboxes ? "Loading…" : "Reload sandboxes"}
          </Button>
        )}
      </div>

      {!blaxelConnected && (
        <p className="text-sm font-normal text-muted-foreground">
          Connect Blaxel above to browse and provision sandboxes directly, or enter a sandbox name manually.
        </p>
      )}

      {blaxelMode === "existing" ? (
        <div className="space-y-2">
          {blaxelSandboxes.length > 0 ? (
            <label htmlFor={`${formId}-blaxel-sandbox-select`} className="block space-y-1.5 text-base">
              <span>Blaxel sandbox</span>
              <select
                id={`${formId}-blaxel-sandbox-select`}
                className={cn(fieldClass, "font-mono")}
                value={selectedSandboxName}
                onChange={(event) => onSelectExistingSandbox(event.currentTarget.value)}
              >
                <option value="">Choose a sandbox…</option>
                {blaxelSandboxes.map((sandbox) => (
                  <option key={sandbox.name} value={sandbox.name}>
                    {sandbox.name}
                    {sandbox.region ? ` (${sandbox.region})` : ""}
                    {sandbox.status ? ` · ${sandbox.status.toLowerCase()}` : ""}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label htmlFor={`${formId}-blaxel-sandbox-manual`} className="block space-y-1.5 text-base">
              <span>Blaxel sandbox name</span>
              <input
                id={`${formId}-blaxel-sandbox-manual`}
                className={cn(fieldClass, "font-mono")}
                value={selectedSandboxName}
                onChange={(event) => onChangeManualSandboxName(event.currentTarget.value)}
                placeholder="my-dev-sandbox"
              />
            </label>
          )}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          <label htmlFor={`${formId}-new-sandbox-name`} className="space-y-1.5 text-base">
            <span>New sandbox name</span>
            <input
              id={`${formId}-new-sandbox-name`}
              className={cn(fieldClass, "font-mono")}
              value={newSandboxName}
              onChange={(event) => onChangeNewSandboxName(event.currentTarget.value)}
              placeholder="roder-remote-dev"
            />
          </label>
          <label htmlFor={`${formId}-new-sandbox-image`} className="space-y-1.5 text-base">
            <span>Image</span>
            <input
              id={`${formId}-new-sandbox-image`}
              className={cn(fieldClass, "font-mono")}
              value={newSandboxImage}
              onChange={(event) => onChangeNewSandboxImage(event.currentTarget.value)}
              placeholder="blaxel/py-app:latest"
            />
          </label>
          <label htmlFor={`${formId}-new-sandbox-memory`} className="space-y-1.5 text-base">
            <span>Memory (MB)</span>
            <input
              id={`${formId}-new-sandbox-memory`}
              type="number"
              min={512}
              step={512}
              className={cn(fieldClass, "font-mono")}
              value={newSandboxMemory}
              onChange={(event) => onChangeNewSandboxMemory(event.currentTarget.value)}
            />
          </label>
        </div>
      )}

      {blaxelWorkspaces.length > 1 && (
        <p className="text-sm font-normal text-muted-foreground">
          Active Blaxel workspace: <span className="font-mono">{effectiveBlaxelWorkspace}</span>
        </p>
      )}

      {tailscaleConfigured && (
        <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            checked={blaxelTailscaleEnabled}
            onChange={(event) => onToggleTailscale(event.currentTarget.checked)}
            className="size-4 rounded border-input accent-primary"
          />
          <span>Inject ephemeral Tailscale WireGuard tunnel into this sandbox</span>
        </label>
      )}
    </div>
  );
}
