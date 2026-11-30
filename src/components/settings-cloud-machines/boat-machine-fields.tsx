import { Play, RefreshCw, Ship, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { BoatSandboxSize, BoatSandboxSummary } from "@/lib/cloud-machines";
import { cn } from "@/lib/utils";
import { fieldClass } from "./machine-config";

type BoatMachineFieldsProps = {
  formId: string;
  boatMode: "existing" | "create";
  boatConnected: boolean;
  boatAuthInProgress: boolean;
  savingCredentials: boolean;
  loadingSandboxes: boolean;
  boatSandboxes: BoatSandboxSummary[];
  selectedBoatSandboxId: string;
  selectedBoatSandbox: BoatSandboxSummary | null;
  boatSandboxActionId: string | null;
  newBoatSandboxName: string;
  newBoatSandboxSize: BoatSandboxSize;
  newBoatSandboxEnvironment: string;
  boatTailscaleEnabled: boolean;
  tailscaleConfigured: boolean;
  canStartOAuth: boolean;
  onRefreshBoatSandboxes?: () => Promise<void>;
  onChangeMode: (mode: "existing" | "create") => void;
  onStartSignIn: () => void;
  onSelectExistingSandbox: (sandboxId: string) => void;
  onChangeManualSandboxId: (sandboxId: string) => void;
  onLifecycleAction: (sandboxId: string, action: "stop" | "resume") => Promise<void>;
  onChangeNewSandboxName: (next: string) => void;
  onChangeNewSandboxSize: (size: BoatSandboxSize) => void;
  onChangeNewSandboxEnvironment: (env: string) => void;
  onToggleTailscale: (enabled: boolean) => void;
};

export function BoatMachineFields({
  formId,
  boatMode,
  boatConnected,
  boatAuthInProgress,
  savingCredentials,
  loadingSandboxes,
  boatSandboxes,
  selectedBoatSandboxId,
  selectedBoatSandbox,
  boatSandboxActionId,
  newBoatSandboxName,
  newBoatSandboxSize,
  newBoatSandboxEnvironment,
  boatTailscaleEnabled,
  tailscaleConfigured,
  canStartOAuth,
  onRefreshBoatSandboxes,
  onChangeMode,
  onStartSignIn,
  onSelectExistingSandbox,
  onChangeManualSandboxId,
  onLifecycleAction,
  onChangeNewSandboxName,
  onChangeNewSandboxSize,
  onChangeNewSandboxEnvironment,
  onToggleTailscale,
}: BoatMachineFieldsProps): React.JSX.Element {
  return (
    <div className="space-y-3 rounded-xl bg-muted/30 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg bg-background p-0.5 ring-1 ring-border/70">
          <button
            type="button"
            className={cn(
              "rounded-md px-2.5 py-1 text-sm font-medium transition-colors",
              boatMode === "existing" ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => onChangeMode("existing")}
          >
            Existing sandbox
          </button>
          <button
            type="button"
            className={cn(
              "rounded-md px-2.5 py-1 text-sm font-medium transition-colors",
              boatMode === "create" ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => onChangeMode("create")}
          >
            Create new sandbox
          </button>
        </div>
        {boatConnected && typeof onRefreshBoatSandboxes === "function" && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={loadingSandboxes}
            onClick={() => void onRefreshBoatSandboxes()}
          >
            <RefreshCw className={cn("size-3.5", loadingSandboxes && "animate-spin")} />
            {loadingSandboxes ? "Loading…" : "Reload sandboxes"}
          </Button>
        )}
      </div>

      {!boatConnected && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-background px-3 py-2.5 ring-1 ring-border/70">
          <p className="text-sm font-normal text-muted-foreground">
            Sign in with Boat to browse and provision sandboxes directly.
          </p>
          {canStartOAuth && (
            <Button type="button" size="sm" disabled={savingCredentials || boatAuthInProgress} onClick={onStartSignIn}>
              <Ship className="size-3.5" />
              {boatAuthInProgress ? "Signing in…" : "Sign in with Boat"}
            </Button>
          )}
        </div>
      )}

      {boatMode === "existing" ? (
        <div className="space-y-2.5">
          {boatSandboxes.length > 0 ? (
            <div className="space-y-2">
              <label htmlFor={`${formId}-boat-sandbox-select`} className="block space-y-1.5 text-base">
                <span>Boat sandbox</span>
                <select
                  id={`${formId}-boat-sandbox-select`}
                  className={cn(fieldClass, "font-mono")}
                  value={selectedBoatSandboxId}
                  onChange={(event) => onSelectExistingSandbox(event.currentTarget.value)}
                >
                  <option value="">Choose a Boat sandbox…</option>
                  {boatSandboxes.map((sandbox) => (
                    <option key={sandbox.id} value={sandbox.id}>
                      {sandbox.name ? `${sandbox.name} (${sandbox.id})` : sandbox.id}
                      {sandbox.state ? ` · ${sandbox.state.toLowerCase()}` : ""}
                    </option>
                  ))}
                </select>
              </label>
              {selectedBoatSandbox && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                  <span>
                    State: <span className="font-mono text-foreground">{selectedBoatSandbox.state}</span>
                    {selectedBoatSandbox.desktopAvailable ? " · Desktop available" : ""}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {selectedBoatSandbox.state.toLowerCase() === "stopped" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={boatSandboxActionId === selectedBoatSandbox.id}
                        onClick={() => void onLifecycleAction(selectedBoatSandbox.id, "resume")}
                      >
                        <Play className="size-3.5" />
                        {boatSandboxActionId === selectedBoatSandbox.id ? "Resuming…" : "Resume"}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={boatSandboxActionId === selectedBoatSandbox.id}
                        onClick={() => void onLifecycleAction(selectedBoatSandbox.id, "stop")}
                      >
                        <Square className="size-3.5" />
                        {boatSandboxActionId === selectedBoatSandbox.id ? "Stopping…" : "Stop"}
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <label htmlFor={`${formId}-boat-sandbox-manual`} className="block space-y-1.5 text-base">
              <span>Boat sandbox ID</span>
              <input
                id={`${formId}-boat-sandbox-manual`}
                className={cn(fieldClass, "font-mono")}
                value={selectedBoatSandboxId}
                onChange={(event) => onChangeManualSandboxId(event.currentTarget.value)}
                placeholder="bx_abc123def456"
              />
            </label>
          )}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          <label htmlFor={`${formId}-new-boat-name`} className="space-y-1.5 text-base">
            <span>Sandbox name (optional)</span>
            <input
              id={`${formId}-new-boat-name`}
              className={cn(fieldClass, "font-mono")}
              value={newBoatSandboxName}
              onChange={(event) => onChangeNewSandboxName(event.currentTarget.value)}
              placeholder="roder-boat-dev"
            />
          </label>
          <label htmlFor={`${formId}-new-boat-size`} className="space-y-1.5 text-base">
            <span>Size</span>
            <select
              id={`${formId}-new-boat-size`}
              className={fieldClass}
              value={newBoatSandboxSize}
              onChange={(event) => onChangeNewSandboxSize(event.currentTarget.value as BoatSandboxSize)}
            >
              <option value="small">small</option>
              <option value="default">default (4 vCPU · 8 GB)</option>
              <option value="large">large</option>
              <option value="xlarge">xlarge</option>
            </select>
          </label>
          <label htmlFor={`${formId}-new-boat-env`} className="space-y-1.5 text-base">
            <span>Environment (optional)</span>
            <input
              id={`${formId}-new-boat-env`}
              className={cn(fieldClass, "font-mono")}
              value={newBoatSandboxEnvironment}
              onChange={(event) => onChangeNewSandboxEnvironment(event.currentTarget.value)}
              placeholder="base"
            />
          </label>
        </div>
      )}

      {tailscaleConfigured && (
        <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            checked={boatTailscaleEnabled}
            onChange={(event) => onToggleTailscale(event.currentTarget.checked)}
            className="size-4 rounded border-input accent-primary"
          />
          <span>Inject ephemeral Tailscale WireGuard tunnel into this Boat sandbox</span>
        </label>
      )}
    </div>
  );
}
