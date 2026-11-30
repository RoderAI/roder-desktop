import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SshConfigHostEntry } from "@/lib/cloud-machines";
import { cn } from "@/lib/utils";
import { fieldClass } from "./machine-config";

type SshMachineFieldsProps = {
  formId: string;
  sshQuickTarget: string;
  sshHost: string;
  sshUser: string;
  sshPort: string;
  sshIdentityFile: string;
  sshProxyJump: string;
  sshTailscaleEnabled: boolean;
  sshConfigHosts: SshConfigHostEntry[];
  sshIdentityFiles: string[];
  tailscaleConfigured: boolean;
  onRefreshSsh?: () => Promise<void>;
  onChangeQuickTarget: (raw: string) => void;
  onImportSshConfigHost: (entry: SshConfigHostEntry) => void;
  onChangeHost: (next: string) => void;
  onChangeUser: (next: string) => void;
  onChangePort: (next: string) => void;
  onChangeIdentityFile: (next: string) => void;
  onChangeProxyJump: (next: string) => void;
  onToggleTailscale: (enabled: boolean) => void;
};

export function SshMachineFields({
  formId,
  sshQuickTarget,
  sshHost,
  sshUser,
  sshPort,
  sshIdentityFile,
  sshProxyJump,
  sshTailscaleEnabled,
  sshConfigHosts,
  sshIdentityFiles,
  tailscaleConfigured,
  onRefreshSsh,
  onChangeQuickTarget,
  onImportSshConfigHost,
  onChangeHost,
  onChangeUser,
  onChangePort,
  onChangeIdentityFile,
  onChangeProxyJump,
  onToggleTailscale,
}: SshMachineFieldsProps): React.JSX.Element {
  return (
    <div className="space-y-3 rounded-xl bg-muted/30 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-normal text-muted-foreground">
          Paste an SSH target (<span className="font-mono">user@host:port</span> or{" "}
          <span className="font-mono">ssh -i ~/.ssh/key user@host</span>) or pick from{" "}
          <span className="font-mono">~/.ssh/config</span>. Works on macOS and Linux.
        </p>
        {typeof onRefreshSsh === "function" && (
          <Button type="button" size="sm" variant="ghost" onClick={() => void onRefreshSsh()}>
            <RefreshCw className="size-3.5" />
            Reload ~/.ssh
          </Button>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label htmlFor={`${formId}-ssh-quick`} className="space-y-1.5 text-base">
          <span>Quick paste (optional)</span>
          <input
            id={`${formId}-ssh-quick`}
            className={cn(fieldClass, "font-mono")}
            spellCheck={false}
            value={sshQuickTarget}
            onChange={(event) => onChangeQuickTarget(event.currentTarget.value)}
            placeholder="ssh -p 22 ubuntu@dev.example.com"
          />
        </label>

        {sshConfigHosts.length > 0 && (
          <label htmlFor={`${formId}-ssh-config-select`} className="space-y-1.5 text-base">
            <span>From ~/.ssh/config</span>
            <select
              id={`${formId}-ssh-config-select`}
              className={cn(fieldClass, "font-mono")}
              value={sshConfigHosts.some((entry) => entry.alias === sshHost) ? sshHost : ""}
              onChange={(event) => {
                const selected = sshConfigHosts.find((entry) => entry.alias === event.currentTarget.value);
                if (selected) onImportSshConfigHost(selected);
              }}
            >
              <option value="">Choose a host alias…</option>
              {sshConfigHosts.map((entry) => (
                <option key={entry.alias} value={entry.alias}>
                  {entry.alias}
                  {entry.hostName !== entry.alias ? ` (${entry.hostName})` : ""}
                  {entry.user ? ` · ${entry.user}` : ""}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label htmlFor={`${formId}-ssh-host`} className="space-y-1.5 text-base sm:col-span-1">
          <span>Host or alias</span>
          <input
            id={`${formId}-ssh-host`}
            className={cn(fieldClass, "font-mono")}
            value={sshHost}
            onChange={(event) => onChangeHost(event.currentTarget.value)}
            placeholder="dev.example.com"
          />
        </label>
        <label htmlFor={`${formId}-ssh-user`} className="space-y-1.5 text-base">
          <span>Username (optional)</span>
          <input
            id={`${formId}-ssh-user`}
            className={cn(fieldClass, "font-mono")}
            value={sshUser}
            onChange={(event) => onChangeUser(event.currentTarget.value)}
            placeholder="ubuntu"
          />
        </label>
        <label htmlFor={`${formId}-ssh-port`} className="space-y-1.5 text-base">
          <span>Port</span>
          <input
            id={`${formId}-ssh-port`}
            type="number"
            min={1}
            max={65535}
            className={cn(fieldClass, "font-mono")}
            value={sshPort}
            onChange={(event) => onChangePort(event.currentTarget.value)}
          />
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label htmlFor={`${formId}-ssh-key`} className="space-y-1.5 text-base">
          <span>Identity key path (optional)</span>
          <input
            id={`${formId}-ssh-key`}
            list={sshIdentityFiles.length > 0 ? `${formId}-ssh-keys-list` : undefined}
            className={cn(fieldClass, "font-mono")}
            value={sshIdentityFile}
            onChange={(event) => onChangeIdentityFile(event.currentTarget.value)}
            placeholder="~/.ssh/id_ed25519 (default agent/config)"
          />
          {sshIdentityFiles.length > 0 && (
            <datalist id={`${formId}-ssh-keys-list`}>
              {sshIdentityFiles.map((keyPath) => (
                <option key={keyPath} value={keyPath}>
                  {keyPath}
                </option>
              ))}
            </datalist>
          )}
        </label>
        <label htmlFor={`${formId}-ssh-jump`} className="space-y-1.5 text-base">
          <span>ProxyJump / bastion (optional)</span>
          <input
            id={`${formId}-ssh-jump`}
            className={cn(fieldClass, "font-mono")}
            value={sshProxyJump}
            onChange={(event) => onChangeProxyJump(event.currentTarget.value)}
            placeholder="bastion@jump.example.com"
          />
        </label>
      </div>

      {tailscaleConfigured && (
        <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            checked={sshTailscaleEnabled}
            onChange={(event) => onToggleTailscale(event.currentTarget.checked)}
            className="size-4 rounded border-input accent-primary"
          />
          <span>Inject ephemeral Tailscale WireGuard tunnel on this SSH server</span>
        </label>
      )}
    </div>
  );
}
