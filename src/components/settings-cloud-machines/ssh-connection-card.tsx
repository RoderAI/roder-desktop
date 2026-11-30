import { CheckCircle2, Plus, RefreshCw, Server } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { LocalSshEnvironment, SshConfigHostEntry } from "@/lib/cloud-machines";
import { STATUS_TONES } from "@/lib/status-tones";
import { cn } from "@/lib/utils";

type SshConnectionCardProps = {
  hidden: boolean;
  busy: boolean;
  localSsh: LocalSshEnvironment | null;
  sshConfigHosts: SshConfigHostEntry[];
  sshIdentityFiles: string[];
  sshProviderAvailable: boolean;
  onRefreshSsh?: () => Promise<void>;
  onAddSshServer: () => void;
  onImportSshConfigHost: (entry: SshConfigHostEntry) => void;
};

export function SshConnectionCard({
  hidden,
  busy,
  localSsh,
  sshConfigHosts,
  sshIdentityFiles,
  sshProviderAvailable,
  onRefreshSsh,
  onAddSshServer,
  onImportSshConfigHost,
}: SshConnectionCardProps): React.JSX.Element {
  return (
    <div hidden={hidden} className="space-y-3 border-b border-border px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-medium">
            <Server className="size-4 text-muted-foreground" />
            SSH servers
          </h2>
          <p className="mt-1 text-sm font-normal text-muted-foreground">
            Connect to any macOS or Linux machine over SSH using your local{" "}
            <span className="font-mono">~/.ssh/config</span> or SSH keys, with automatic{" "}
            <span className="font-mono">remote-roder</span> tunneling and optional Tailscale injection.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {localSsh?.installed ? (
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium",
                STATUS_TONES.success.pill,
              )}
            >
              <CheckCircle2 className="size-3.5" />
              OpenSSH ready
              {sshConfigHosts.length > 0
                ? ` · ${sshConfigHosts.length} ${sshConfigHosts.length === 1 ? "host" : "hosts"}`
                : ""}
            </span>
          ) : (
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium",
                STATUS_TONES.neutral.pill,
              )}
            >
              SSH client ready on macOS/Linux
            </span>
          )}
          {typeof onRefreshSsh === "function" && (
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void onRefreshSsh()}>
              <RefreshCw className="size-3.5" />
              Scan ~/.ssh
            </Button>
          )}
          {sshProviderAvailable && (
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onAddSshServer}>
              <Plus className="size-3.5" />
              Add SSH server
            </Button>
          )}
        </div>
      </div>

      {(sshConfigHosts.length > 0 || sshIdentityFiles.length > 0) && (
        <div className="space-y-2 rounded-lg bg-muted/30 p-3 text-sm">
          {sshIdentityFiles.length > 0 && (
            <p className="font-normal text-muted-foreground">
              Detected SSH keys ({sshIdentityFiles.length}):{" "}
              <span className="font-mono text-foreground">{sshIdentityFiles.slice(0, 4).join(", ")}</span>
              {sshIdentityFiles.length > 4 ? ` +${sshIdentityFiles.length - 4} more` : ""}
            </p>
          )}
          {sshConfigHosts.length > 0 && (
            <div className="space-y-1.5">
              <p className="font-normal text-muted-foreground">Hosts in ~/.ssh/config (click to configure):</p>
              <div className="flex flex-wrap gap-1.5">
                {sshConfigHosts.map((hostEntry) => (
                  <Button
                    key={hostEntry.alias}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 rounded-md font-mono text-sm"
                    onClick={() => onImportSshConfigHost(hostEntry)}
                  >
                    <Server className="size-3" />
                    <span>{hostEntry.alias}</span>
                    {hostEntry.hostName !== hostEntry.alias && (
                      <span className="text-muted-foreground">({hostEntry.hostName})</span>
                    )}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
