import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { TailscalePeerSummary } from "@/lib/cloud-machines";
import { cn } from "@/lib/utils";
import { fieldClass } from "./machine-config";

type TailscaleMachineFieldsProps = {
  formId: string;
  tailscalePeers: TailscalePeerSummary[];
  tailscalePeerHost: string;
  tailscalePeerIp: string;
  tailscaleSshUser: string;
  tailscaleSshPort: string;
  onRefreshTailscale?: () => Promise<void>;
  onSelectPeer: (selectedIpOrDns: string) => void;
  onChangeHost: (next: string) => void;
  onChangeIp: (next: string) => void;
  onChangeSshUser: (next: string) => void;
  onChangeSshPort: (next: string) => void;
};

export function TailscaleMachineFields({
  formId,
  tailscalePeers,
  tailscalePeerHost,
  tailscalePeerIp,
  tailscaleSshUser,
  tailscaleSshPort,
  onRefreshTailscale,
  onSelectPeer,
  onChangeHost,
  onChangeIp,
  onChangeSshUser,
  onChangeSshPort,
}: TailscaleMachineFieldsProps): React.JSX.Element {
  return (
    <div className="space-y-3 rounded-xl bg-muted/30 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-normal text-muted-foreground">
          Pick any machine on your tailnet to run agents, files, review, and interactive terminal directly over
          Tailscale SSH / <span className="font-mono">remote-roder</span>.
        </p>
        {onRefreshTailscale && (
          <Button type="button" size="sm" variant="ghost" onClick={() => void onRefreshTailscale()}>
            <RefreshCw className="size-3.5" />
            Reload peers
          </Button>
        )}
      </div>

      {tailscalePeers.length > 0 && (
        <label htmlFor={`${formId}-tailscale-peer-select`} className="block space-y-1.5 text-base">
          <span>Tailscale peer</span>
          <select
            id={`${formId}-tailscale-peer-select`}
            className={cn(fieldClass, "font-mono")}
            value={tailscalePeerIp || tailscalePeerHost}
            onChange={(event) => onSelectPeer(event.currentTarget.value)}
          >
            <option value="">Choose a peer on your tailnet…</option>
            {tailscalePeers.map((peer) => (
              <option key={peer.id} value={peer.tailscaleIp}>
                {peer.online ? "● " : "○ "}
                {peer.hostName} ({peer.os}) · {peer.tailscaleIp}
                {peer.online ? " · online" : " · offline"}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <label htmlFor={`${formId}-ts-peer-host`} className="space-y-1.5 text-base">
          <span>Tailscale hostname</span>
          <input
            id={`${formId}-ts-peer-host`}
            className={cn(fieldClass, "font-mono")}
            value={tailscalePeerHost}
            onChange={(event) => onChangeHost(event.currentTarget.value)}
            placeholder="devbox.tailnet.ts.net"
          />
        </label>
        <label htmlFor={`${formId}-ts-peer-ip`} className="space-y-1.5 text-base">
          <span>Tailscale IP (optional)</span>
          <input
            id={`${formId}-ts-peer-ip`}
            className={cn(fieldClass, "font-mono")}
            value={tailscalePeerIp}
            onChange={(event) => onChangeIp(event.currentTarget.value)}
            placeholder="100.x.y.z"
          />
        </label>
        <label htmlFor={`${formId}-ts-ssh-user`} className="space-y-1.5 text-base">
          <span>SSH user (optional)</span>
          <input
            id={`${formId}-ts-ssh-user`}
            className={cn(fieldClass, "font-mono")}
            value={tailscaleSshUser}
            onChange={(event) => onChangeSshUser(event.currentTarget.value)}
            placeholder="auto / Tailscale SSH"
          />
        </label>
        <label htmlFor={`${formId}-ts-ssh-port`} className="space-y-1.5 text-base">
          <span>SSH port</span>
          <input
            id={`${formId}-ts-ssh-port`}
            type="number"
            min={1}
            max={65535}
            className={cn(fieldClass, "font-mono")}
            value={tailscaleSshPort}
            onChange={(event) => onChangeSshPort(event.currentTarget.value)}
          />
        </label>
      </div>
    </div>
  );
}
