import { Cloud, Network, Pencil, PlugZap, Plus, Server, Ship, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { CloudMachine, CloudMachineTestResult, CloudRunnerProvider } from "@/lib/cloud-machines";
import { roderIpc } from "@/lib/roder-ipc";
import { statusTone } from "@/lib/status-tones";
import { cn } from "@/lib/utils";

type SavedMachinesListProps = {
  hidden: boolean;
  machines: CloudMachine[];
  providers: CloudRunnerProvider[];
  busy: boolean;
  cloudSupported: boolean;
  showMachineForm: boolean;
  onOpenMachineForm: () => void;
  onManageConnections: () => void;
  onStartEditing: (id: string) => Promise<void>;
  onRemoveMachine: (id: string) => Promise<void>;
  onRemoved: (id: string) => void;
  onError: (message: string) => void;
};

export function SavedMachinesList({
  hidden,
  machines,
  providers,
  busy,
  cloudSupported,
  showMachineForm,
  onOpenMachineForm,
  onManageConnections,
  onStartEditing,
  onRemoveMachine,
  onRemoved,
  onError,
}: SavedMachinesListProps): React.JSX.Element {
  const [pendingRemoval, setPendingRemoval] = useState<string | null>(null);
  const [testingMachineId, setTestingMachineId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, CloudMachineTestResult>>({});

  async function testMachineConnection(id: string): Promise<void> {
    setTestingMachineId(id);
    onError("");
    try {
      const result = await roderIpc.testCloudMachine({ id });
      setTestResults((current) => ({ ...current, [id]: result }));
    } catch (cause) {
      setTestResults((current) => ({
        ...current,
        [id]: {
          ok: false,
          status: "ERROR",
          message: cause instanceof Error ? cause.message : "Connection test failed.",
        },
      }));
    } finally {
      setTestingMachineId(null);
    }
  }

  async function handleRemoveMachine(id: string): Promise<void> {
    onError("");
    try {
      await onRemoveMachine(id);
      onRemoved(id);
      setPendingRemoval(null);
    } catch {
      onError("Could not remove the machine. Try again.");
    }
  }

  return (
    <div hidden={hidden} className="space-y-4 px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-medium">
            Saved machines <span className="ml-1 text-sm text-muted-foreground">{machines.length}</span>
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Profiles apply to new threads only. Removing a profile does not stop or delete the remote machine.
          </p>
        </div>
        {!showMachineForm && (
          <Button type="button" size="sm" disabled={!cloudSupported || busy} onClick={onOpenMachineForm}>
            <Plus className="size-3.5" />
            Add machine
          </Button>
        )}
      </div>
      {machines.length === 0 ? (
        <div className="flex gap-3 rounded-xl border border-dashed border-border p-4">
          <Cloud className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div>
            <p className="text-base font-medium">No cloud machines configured.</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Add a machine to run new threads remotely, or keep running threads locally.
            </p>
            {cloudSupported && (
              <Button type="button" size="sm" variant="ghost" className="mt-2" onClick={onManageConnections}>
                Manage connections
              </Button>
            )}
          </div>
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {machines.map((machine) => {
            const supported = providers.some((provider) => provider.provider_id === machine.providerId);
            const testResult = testResults[machine.id];
            return (
              <li key={machine.id} className="space-y-2 p-3">
                <div className="flex flex-wrap items-center gap-3">
                  {machine.providerId === "tailscale" ? (
                    <Network className="size-4 shrink-0 text-muted-foreground" />
                  ) : machine.providerId === "ssh" ? (
                    <Server className="size-4 shrink-0 text-muted-foreground" />
                  ) : machine.providerId === "boat" ? (
                    <Ship className="size-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <Cloud className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="break-words text-base font-medium">{machine.name}</div>
                    <div className="break-all font-mono text-sm text-muted-foreground">
                      {machine.providerId} &middot; {machine.workspace}
                    </div>
                    {!supported && (
                      <p className="mt-1 text-sm text-muted-foreground">
                        Provider unavailable in the current runtime. Refresh providers or use another profile.
                      </p>
                    )}
                  </div>
                  {pendingRemoval === machine.id ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm">Remove profile?</span>
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => setPendingRemoval(null)}>
                        Cancel
                      </Button>
                      <Button
                        size="sm"
                        variant="warning"
                        disabled={busy}
                        onClick={() => void handleRemoveMachine(machine.id)}
                      >
                        Remove
                      </Button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-1">
                      {(machine.providerId === "boat" ||
                        machine.providerId === "blaxel" ||
                        machine.providerId === "tailscale" ||
                        machine.providerId === "ssh") &&
                        cloudSupported && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={busy || testingMachineId === machine.id}
                            onClick={() => void testMachineConnection(machine.id)}
                          >
                            <PlugZap className="size-3.5" />
                            {testingMachineId === machine.id ? "Testing…" : "Test"}
                          </Button>
                        )}
                      {cloudSupported && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          aria-label={`Edit ${machine.name}`}
                          onClick={() => void onStartEditing(machine.id)}
                        >
                          <Pencil className="size-3.5" />
                          Edit
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        aria-label={`Remove ${machine.name}`}
                        onClick={() => setPendingRemoval(machine.id)}
                      >
                        <Trash2 className="size-3.5" />
                        Remove
                      </Button>
                    </div>
                  )}
                </div>
                {testResult && (
                  <p
                    role={testResult.ok ? "status" : "alert"}
                    className={cn(
                      "rounded-md px-2.5 py-1.5 text-sm font-normal",
                      statusTone(testResult.ok ? "success" : "danger").pill,
                    )}
                  >
                    {testResult.message}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
