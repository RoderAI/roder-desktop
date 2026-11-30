import { CheckCircle2, Network, RefreshCw, ShieldCheck, Unplug } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { LocalTailscaleStatus, TailscaleCredentialStatus } from "@/lib/cloud-machines";
import { STATUS_TONES } from "@/lib/status-tones";
import { cn } from "@/lib/utils";
import { fieldClass, type FeedbackMessage } from "./machine-config";

type TailscaleConnectionCardProps = {
  hidden: boolean;
  formId: string;
  savingCredentials: boolean;
  localTailscale: LocalTailscaleStatus | null;
  tailscaleCredentials: TailscaleCredentialStatus | null;
  tailscaleConfigured: boolean;
  onlineTailscalePeerCount: number;
  totalTailscalePeerCount: number;
  onRefreshTailscale?: () => Promise<void>;
  onSaveTailscaleOAuth?: (params: {
    oauthClientId: string;
    oauthClientSecret: string;
    tags?: string[] | string;
    tailnet?: string;
    preferForSandboxes?: boolean;
  }) => Promise<void>;
  onSaveTailscaleAuthKey?: (params: { authKey: string; preferForSandboxes?: boolean }) => Promise<void>;
  onSetTailscaleSandboxPreference?: (preferForSandboxes: boolean) => Promise<void>;
  onClearProviderCredentials?: (providerId: string) => Promise<void>;
};

export function TailscaleConnectionCard({
  hidden,
  formId,
  savingCredentials,
  localTailscale,
  tailscaleCredentials,
  tailscaleConfigured,
  onlineTailscalePeerCount,
  totalTailscalePeerCount,
  onRefreshTailscale,
  onSaveTailscaleOAuth,
  onSaveTailscaleAuthKey,
  onSetTailscaleSandboxPreference,
  onClearProviderCredentials,
}: TailscaleConnectionCardProps): React.JSX.Element {
  const [showTailscaleForm, setShowTailscaleForm] = useState(false);
  const [tailscaleAuthMode, setTailscaleAuthMode] = useState<"oauth" | "auth-key">("oauth");
  const [tailscaleAuthKeyInput, setTailscaleAuthKeyInput] = useState("");
  const [tailscaleOAuthClientId, setTailscaleOAuthClientId] = useState("");
  const [tailscaleOAuthClientSecret, setTailscaleOAuthClientSecret] = useState("");
  const [tailscaleTagsInput, setTailscaleTagsInput] = useState("tag:roder");
  const [tailscaleTailnetInput, setTailscaleTailnetInput] = useState("");
  const [tailscaleFeedback, setTailscaleFeedback] = useState<FeedbackMessage | null>(null);

  async function handleSaveTailscaleCredentials(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setTailscaleFeedback(null);
    try {
      if (tailscaleAuthMode === "oauth") {
        if (!onSaveTailscaleOAuth) return;
        await onSaveTailscaleOAuth({
          oauthClientId: tailscaleOAuthClientId.trim(),
          oauthClientSecret: tailscaleOAuthClientSecret.trim(),
          tags: tailscaleTagsInput.trim() || "tag:roder",
          tailnet: tailscaleTailnetInput.trim() || undefined,
          preferForSandboxes: true,
        });
        setTailscaleOAuthClientSecret("");
        setShowTailscaleForm(false);
        setTailscaleFeedback({
          kind: "info",
          text: "Verified and saved encrypted Tailscale OAuth client. Ephemeral keys will be auto-minted per sandbox.",
        });
      } else {
        if (!onSaveTailscaleAuthKey) return;
        await onSaveTailscaleAuthKey({
          authKey: tailscaleAuthKeyInput.trim(),
          preferForSandboxes: true,
        });
        setTailscaleAuthKeyInput("");
        setShowTailscaleForm(false);
        setTailscaleFeedback({
          kind: "info",
          text: "Saved encrypted Tailscale auth key for automatic sandbox tunneling.",
        });
      }
    } catch (cause) {
      setTailscaleFeedback({
        kind: "error",
        text: cause instanceof Error ? cause.message : "Could not save Tailscale credentials.",
      });
    }
  }

  async function handleToggleTailscaleSandboxes(enabled: boolean): Promise<void> {
    if (!onSetTailscaleSandboxPreference) return;
    setTailscaleFeedback(null);
    try {
      await onSetTailscaleSandboxPreference(enabled);
      setTailscaleFeedback({
        kind: "info",
        text: enabled
          ? "Cloud sandboxes will automatically inject and tunnel over Tailscale."
          : "Cloud sandboxes will use provider preview tunnels unless opted in per machine.",
      });
    } catch (cause) {
      setTailscaleFeedback({
        kind: "error",
        text: cause instanceof Error ? cause.message : "Could not update Tailscale preference.",
      });
    }
  }

  async function handleClearTailscaleCredentials(): Promise<void> {
    if (!onClearProviderCredentials) return;
    setTailscaleFeedback(null);
    try {
      await onClearProviderCredentials("tailscale");
      setTailscaleFeedback({
        kind: "info",
        text: "Cleared saved Tailscale sandbox credentials.",
      });
    } catch (cause) {
      setTailscaleFeedback({
        kind: "error",
        text: cause instanceof Error ? cause.message : "Could not clear Tailscale credentials.",
      });
    }
  }

  return (
    <div hidden={hidden} className="space-y-3 border-b border-border px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-medium">
            <Network className="size-4 text-muted-foreground" />
            Tailscale tunnel
          </h2>
          <p className="mt-1 text-sm font-normal text-muted-foreground">
            Inject ephemeral Tailscale tunnels into cloud sandboxes and connect directly to your own tailnet machines
            over WireGuard.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {localTailscale?.running ? (
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium",
                STATUS_TONES.success.pill,
              )}
            >
              <CheckCircle2 className="size-3.5" />
              Tailnet{localTailscale.magicDnsSuffix ? ` · ${localTailscale.magicDnsSuffix}` : " active"}
            </span>
          ) : (
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium",
                STATUS_TONES.neutral.pill,
              )}
            >
              {localTailscale?.installed ? "Tailscale stopped" : "Tailscale not detected"}
            </span>
          )}
          {onRefreshTailscale && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={savingCredentials}
              onClick={() => void onRefreshTailscale()}
            >
              <RefreshCw className="size-3.5" />
              Scan peers
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant={tailscaleConfigured ? "outline" : "default"}
            disabled={savingCredentials}
            onClick={() => setShowTailscaleForm((open) => !open)}
          >
            <ShieldCheck className="size-3.5" />
            {showTailscaleForm ? "Hide setup" : tailscaleConfigured ? "Update tunnel auth" : "Configure sandbox tunnel"}
          </Button>
          {tailscaleConfigured && tailscaleCredentials?.source !== "env" && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={savingCredentials}
              onClick={() => void handleClearTailscaleCredentials()}
            >
              <Unplug className="size-3.5" />
              Clear
            </Button>
          )}
        </div>
      </div>

      {localTailscale?.running && localTailscale.self && (
        <p className="text-sm font-normal text-muted-foreground">
          This device:{" "}
          <span className="font-mono text-foreground">
            {localTailscale.self.dnsName || localTailscale.self.hostName}
          </span>{" "}
          (<span className="font-mono">{localTailscale.self.tailscaleIp}</span>){" · "}
          {onlineTailscalePeerCount}/{totalTailscalePeerCount} tailnet peers online
        </p>
      )}

      {tailscaleConfigured && tailscaleCredentials && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/30 px-3 py-2.5 text-sm">
          <div className="space-y-0.5">
            <p className="text-foreground">
              Sandbox auto-injection:{" "}
              <span className="font-medium">
                {tailscaleCredentials.mode === "oauth"
                  ? `OAuth auto-minting (${tailscaleCredentials.tags.join(", ") || "tag:roder"})`
                  : `Ephemeral auth key (${tailscaleCredentials.preview ?? "saved"})`}
              </span>
            </p>
            <p className="font-normal text-muted-foreground">
              {tailscaleCredentials.source === "env"
                ? "Loaded from process environment"
                : "Stored encrypted in OS secure storage"}
            </p>
          </div>
          {tailscaleCredentials.source !== "env" && typeof onSetTailscaleSandboxPreference === "function" && (
            <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={tailscaleCredentials.preferForSandboxes}
                disabled={savingCredentials}
                onChange={(event) => void handleToggleTailscaleSandboxes(event.currentTarget.checked)}
                className="size-4 rounded border-input accent-primary"
              />
              <span>Prefer Tailscale for cloud sandboxes</span>
            </label>
          )}
        </div>
      )}

      {tailscaleFeedback && (
        <p
          role={tailscaleFeedback.kind === "error" ? "alert" : "status"}
          className={cn(
            "text-sm font-normal",
            tailscaleFeedback.kind === "error" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {tailscaleFeedback.text}
        </p>
      )}

      {showTailscaleForm && (
        <form
          onSubmit={(event) => void handleSaveTailscaleCredentials(event)}
          className="space-y-3 rounded-lg bg-muted/30 p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg bg-background p-0.5 ring-1 ring-border/70">
              <button
                type="button"
                className={cn(
                  "rounded-md px-2.5 py-1 text-sm font-medium transition-colors",
                  tailscaleAuthMode === "oauth"
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
                onClick={() => setTailscaleAuthMode("oauth")}
              >
                OAuth client (recommended)
              </button>
              <button
                type="button"
                className={cn(
                  "rounded-md px-2.5 py-1 text-sm font-medium transition-colors",
                  tailscaleAuthMode === "auth-key"
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
                onClick={() => setTailscaleAuthMode("auth-key")}
              >
                Auth key
              </button>
            </div>
            <span className="text-sm font-normal text-muted-foreground">
              Encrypted in OS keyring · never stored in thread config
            </span>
          </div>

          {tailscaleAuthMode === "oauth" ? (
            <div className="space-y-3">
              <p className="text-sm font-normal text-muted-foreground">
                Create an OAuth client in Tailscale Admin → Settings → OAuth clients with{" "}
                <span className="font-mono">auth_keys</span> write scope and a tag (e.g.{" "}
                <span className="font-mono">tag:roder</span>). Roder Desktop auto-mints single-use ephemeral keys for
                each sandbox.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label htmlFor={`${formId}-ts-oauth-id`} className="space-y-1 text-sm">
                  <span className="text-muted-foreground">OAuth client ID</span>
                  <input
                    id={`${formId}-ts-oauth-id`}
                    className={cn(fieldClass, "font-mono")}
                    value={tailscaleOAuthClientId}
                    onChange={(event) => setTailscaleOAuthClientId(event.currentTarget.value)}
                    placeholder={tailscaleCredentials?.oauthClientId || "k123456CNTRL"}
                    autoComplete="off"
                    required
                  />
                </label>
                <label htmlFor={`${formId}-ts-oauth-secret`} className="space-y-1 text-sm">
                  <span className="text-muted-foreground">OAuth client secret</span>
                  <input
                    id={`${formId}-ts-oauth-secret`}
                    type="password"
                    className={cn(fieldClass, "font-mono")}
                    value={tailscaleOAuthClientSecret}
                    onChange={(event) => setTailscaleOAuthClientSecret(event.currentTarget.value)}
                    placeholder="tskey-client-..."
                    autoComplete="off"
                    required
                  />
                </label>
                <label htmlFor={`${formId}-ts-tags`} className="space-y-1 text-sm">
                  <span className="text-muted-foreground">Node tag(s)</span>
                  <input
                    id={`${formId}-ts-tags`}
                    className={cn(fieldClass, "font-mono")}
                    value={tailscaleTagsInput}
                    onChange={(event) => setTailscaleTagsInput(event.currentTarget.value)}
                    placeholder="tag:roder"
                    required
                  />
                </label>
                <label htmlFor={`${formId}-ts-tailnet`} className="space-y-1 text-sm">
                  <span className="text-muted-foreground">Tailnet (optional)</span>
                  <input
                    id={`${formId}-ts-tailnet`}
                    className={cn(fieldClass, "font-mono")}
                    value={tailscaleTailnetInput}
                    onChange={(event) => setTailscaleTailnetInput(event.currentTarget.value)}
                    placeholder={localTailscale?.tailnetName || "- (default)"}
                  />
                </label>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-sm font-normal text-muted-foreground">
                Paste a reusable, ephemeral, pre-authorized key from Tailscale Admin → Settings → Keys.
              </p>
              <label htmlFor={`${formId}-ts-authkey`} className="block space-y-1 text-sm">
                <span className="text-muted-foreground">Tailscale auth key</span>
                <input
                  id={`${formId}-ts-authkey`}
                  type="password"
                  className={cn(fieldClass, "font-mono")}
                  value={tailscaleAuthKeyInput}
                  onChange={(event) => setTailscaleAuthKeyInput(event.currentTarget.value)}
                  placeholder="tskey-auth-..."
                  autoComplete="off"
                  required
                />
              </label>
            </div>
          )}

          <div className="flex justify-end">
            <Button
              type="submit"
              size="sm"
              disabled={
                savingCredentials ||
                (tailscaleAuthMode === "oauth"
                  ? !tailscaleOAuthClientId.trim() || !tailscaleOAuthClientSecret.trim()
                  : !tailscaleAuthKeyInput.trim())
              }
            >
              {savingCredentials
                ? "Verifying…"
                : tailscaleAuthMode === "oauth"
                  ? "Verify & save OAuth client"
                  : "Save auth key"}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
