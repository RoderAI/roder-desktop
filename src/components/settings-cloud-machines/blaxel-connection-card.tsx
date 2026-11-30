import { CheckCircle2, KeyRound, Terminal, Unplug } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { BlaxelCliStatus, BlaxelSandboxSummary, CloudProviderCredentialStatus } from "@/lib/cloud-machines";
import { STATUS_TONES } from "@/lib/status-tones";
import { cn } from "@/lib/utils";
import { fieldClass, type FeedbackMessage } from "./machine-config";

type BlaxelConnectionCardProps = {
  hidden: boolean;
  formId: string;
  savingCredentials: boolean;
  blaxelConnected: boolean;
  blaxelCredential: CloudProviderCredentialStatus | null;
  blaxelCli: BlaxelCliStatus | null;
  blaxelSandboxes: BlaxelSandboxSummary[];
  effectiveBlaxelWorkspace: string;
  credentialFeedback: FeedbackMessage | null;
  onImportBlaxelCli?: (workspace?: string) => Promise<void>;
  onSaveBlaxelCredentials?: (params: { apiKey: string; workspace?: string }) => Promise<void>;
  onDisconnect: () => Promise<void>;
  onFeedback: (feedback: FeedbackMessage | null) => void;
};

export function BlaxelConnectionCard({
  hidden,
  formId,
  savingCredentials,
  blaxelConnected,
  blaxelCredential,
  blaxelCli,
  blaxelSandboxes,
  effectiveBlaxelWorkspace,
  credentialFeedback,
  onImportBlaxelCli,
  onSaveBlaxelCredentials,
  onDisconnect,
  onFeedback,
}: BlaxelConnectionCardProps): React.JSX.Element {
  const [showBlaxelKeyForm, setShowBlaxelKeyForm] = useState(false);
  const [blaxelApiKey, setBlaxelApiKey] = useState("");
  const [blaxelWorkspaceInput, setBlaxelWorkspaceInput] = useState("");

  async function handleImportBlaxelCli(): Promise<void> {
    if (!onImportBlaxelCli) return;
    onFeedback(null);
    try {
      await onImportBlaxelCli(blaxelCli?.workspace ?? undefined);
      setShowBlaxelKeyForm(false);
      onFeedback({
        kind: "info",
        text: `Connected to Blaxel${blaxelCli?.workspace ? ` (${blaxelCli.workspace})` : ""} via Blaxel CLI and refreshed the engine.`,
      });
    } catch (cause) {
      onFeedback({
        kind: "error",
        text: cause instanceof Error ? cause.message : "Could not import credentials from Blaxel CLI.",
      });
    }
  }

  async function handleSaveBlaxelKey(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!onSaveBlaxelCredentials) return;
    onFeedback(null);
    try {
      await onSaveBlaxelCredentials({
        apiKey: blaxelApiKey.trim(),
        workspace: blaxelWorkspaceInput.trim() || undefined,
      });
      setBlaxelApiKey("");
      setShowBlaxelKeyForm(false);
      onFeedback({
        kind: "info",
        text: "Saved encrypted Blaxel credentials and refreshed the engine.",
      });
    } catch (cause) {
      onFeedback({
        kind: "error",
        text: cause instanceof Error ? cause.message : "Could not save Blaxel credentials.",
      });
    }
  }

  return (
    <div hidden={hidden} className="space-y-3 border-b border-border px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-medium">
            <KeyRound className="size-4 text-muted-foreground" />
            Blaxel connection
          </h2>
          <p className="mt-1 text-sm font-normal text-muted-foreground">
            Credentials are encrypted in OS secure storage and injected automatically into the Roder engine and remote
            workspace tools.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {blaxelConnected ? (
            <>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium",
                  STATUS_TONES.success.pill,
                )}
              >
                <CheckCircle2 className="size-3.5" />
                Connected{effectiveBlaxelWorkspace ? ` · ${effectiveBlaxelWorkspace}` : ""}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={savingCredentials}
                onClick={() => setShowBlaxelKeyForm((open) => !open)}
              >
                Update key
              </Button>
              {blaxelCredential?.source !== "env" && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={savingCredentials}
                  onClick={() => void onDisconnect()}
                >
                  <Unplug className="size-3.5" />
                  Disconnect
                </Button>
              )}
            </>
          ) : (
            <>
              {blaxelCli?.authenticated && (
                <Button
                  type="button"
                  size="sm"
                  disabled={savingCredentials}
                  onClick={() => void handleImportBlaxelCli()}
                >
                  <Terminal className="size-3.5" />
                  {savingCredentials
                    ? "Connecting…"
                    : `Connect from Blaxel CLI${blaxelCli.workspace ? ` (${blaxelCli.workspace})` : ""}`}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant={blaxelCli?.authenticated ? "outline" : "default"}
                disabled={savingCredentials}
                onClick={() => setShowBlaxelKeyForm((open) => !open)}
              >
                <KeyRound className="size-3.5" />
                {showBlaxelKeyForm ? "Hide key form" : "Use API key"}
              </Button>
            </>
          )}
        </div>
      </div>

      {blaxelConnected && blaxelCredential?.preview && (
        <p className="text-sm font-normal text-muted-foreground">
          Active key: <span className="font-mono">{blaxelCredential.preview}</span>
          {" · "}
          Source:{" "}
          {blaxelCredential.source === "blaxel-cli"
            ? "Imported from Blaxel CLI"
            : blaxelCredential.source === "env"
              ? "Process environment"
              : "Saved API key"}
          {blaxelSandboxes.length > 0 ? ` · ${blaxelSandboxes.length} sandboxes available` : ""}
        </p>
      )}

      {credentialFeedback && (
        <p
          role={credentialFeedback.kind === "error" ? "alert" : "status"}
          className={cn(
            "text-sm font-normal",
            credentialFeedback.kind === "error" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {credentialFeedback.text}
        </p>
      )}

      {showBlaxelKeyForm && (
        <form
          onSubmit={(event) => void handleSaveBlaxelKey(event)}
          className="grid gap-3 rounded-lg bg-muted/30 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,12rem)_auto]"
        >
          <label htmlFor={`${formId}-blaxel-key`} className="space-y-1 text-sm">
            <span className="text-muted-foreground">Blaxel API key</span>
            <input
              id={`${formId}-blaxel-key`}
              type="password"
              className={cn(fieldClass, "font-mono")}
              value={blaxelApiKey}
              onChange={(event) => setBlaxelApiKey(event.currentTarget.value)}
              placeholder="bl_..."
              autoComplete="off"
              required
            />
          </label>
          <label htmlFor={`${formId}-blaxel-workspace`} className="space-y-1 text-sm">
            <span className="text-muted-foreground">Workspace (optional)</span>
            <input
              id={`${formId}-blaxel-workspace`}
              className={cn(fieldClass, "font-mono")}
              value={blaxelWorkspaceInput}
              onChange={(event) => setBlaxelWorkspaceInput(event.currentTarget.value)}
              placeholder={effectiveBlaxelWorkspace || "auto-detect"}
            />
          </label>
          <div className="flex items-end">
            <Button type="submit" size="sm" disabled={savingCredentials || !blaxelApiKey.trim()}>
              {savingCredentials ? "Saving…" : "Connect"}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
