import { CheckCircle2, ExternalLink, KeyRound, LoaderCircle, Plus, Ship, Unplug } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { BoatCredentialStatus, BoatOAuthState, BoatSandboxSummary } from "@/lib/cloud-machines";
import { STATUS_TONES } from "@/lib/status-tones";
import { cn } from "@/lib/utils";
import { fieldClass, type FeedbackMessage } from "./machine-config";

type BoatConnectionCardProps = {
  hidden: boolean;
  formId: string;
  busy: boolean;
  savingCredentials: boolean;
  boatProviderAvailable: boolean;
  boatConnected: boolean;
  boatAuthInProgress: boolean;
  boatAccountLabel: string | null;
  boatCredentials: BoatCredentialStatus | null;
  boatAuthState: BoatOAuthState | null;
  boatSandboxes: BoatSandboxSummary[];
  boatFeedback: FeedbackMessage | null;
  canStartOAuth: boolean;
  onStartOAuth: () => Promise<void>;
  onCancelOAuth: () => Promise<void>;
  onSaveApiKey?: (apiKey: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  onFeedback: (feedback: FeedbackMessage | null) => void;
  onAddBoatSandbox: () => void;
};

export function BoatConnectionCard({
  hidden,
  formId,
  busy,
  savingCredentials,
  boatProviderAvailable,
  boatConnected,
  boatAuthInProgress,
  boatAccountLabel,
  boatCredentials,
  boatAuthState,
  boatSandboxes,
  boatFeedback,
  canStartOAuth,
  onStartOAuth,
  onCancelOAuth,
  onSaveApiKey,
  onSignOut,
  onFeedback,
  onAddBoatSandbox,
}: BoatConnectionCardProps): React.JSX.Element {
  const [showBoatKeyForm, setShowBoatKeyForm] = useState(false);
  const [boatApiKey, setBoatApiKey] = useState("");

  async function handleSaveBoatApiKey(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!onSaveApiKey) return;
    onFeedback(null);
    try {
      await onSaveApiKey(boatApiKey.trim());
      setBoatApiKey("");
      setShowBoatKeyForm(false);
      onFeedback({
        kind: "info",
        text: "Verified and saved encrypted Boat API key.",
      });
    } catch (cause) {
      onFeedback({
        kind: "error",
        text: cause instanceof Error ? cause.message : "Could not save Boat API key.",
      });
    }
  }

  return (
    <div hidden={hidden} className="space-y-3 border-b border-border px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-medium">
            <Ship className="size-4 text-muted-foreground" />
            Boat
          </h2>
          <p className="mt-1 text-sm font-normal text-muted-foreground">
            Sign in with Boat to create and manage isolated cloud sandboxes with native agent execution, files, git
            review, SSH terminal, port hosting, and desktop streaming.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {boatConnected ? (
            <>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium",
                  STATUS_TONES.success.pill,
                )}
              >
                <CheckCircle2 className="size-3.5" />
                Connected{boatAccountLabel ? ` · ${boatAccountLabel}` : ""}
              </span>
              {boatCredentials?.mode !== "oauth" && canStartOAuth && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={savingCredentials || boatAuthInProgress}
                  onClick={() => void onStartOAuth()}
                >
                  <Ship className="size-3.5" />
                  Sign in with Boat
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={savingCredentials}
                onClick={() => setShowBoatKeyForm((open) => !open)}
              >
                {boatCredentials?.mode === "api-key" ? "Update key" : "Use API key"}
              </Button>
              {boatCredentials?.source !== "env" && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={savingCredentials}
                  onClick={() => void onSignOut()}
                >
                  <Unplug className="size-3.5" />
                  Sign out
                </Button>
              )}
            </>
          ) : boatAuthInProgress ? (
            <Button type="button" size="sm" variant="outline" onClick={() => void onCancelOAuth()}>
              Cancel sign-in
            </Button>
          ) : (
            <>
              {canStartOAuth && (
                <Button type="button" size="sm" disabled={savingCredentials} onClick={() => void onStartOAuth()}>
                  <Ship className="size-3.5" />
                  Sign in with Boat
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={savingCredentials}
                onClick={() => setShowBoatKeyForm((open) => !open)}
              >
                <KeyRound className="size-3.5" />
                {showBoatKeyForm ? "Hide key form" : "Use API key"}
              </Button>
            </>
          )}
        </div>
      </div>

      {boatAuthInProgress && boatAuthState && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/30 px-3.5 py-2.5 text-sm">
          <div className="flex items-center gap-2 text-foreground">
            <LoaderCircle className="size-4 shrink-0 animate-spin text-muted-foreground" />
            <span>{boatAuthState.message || "Waiting for Boat sign-in in your browser…"}</span>
          </div>
          {boatAuthState.authUrl && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void window.roderDesktop.openExternal(boatAuthState.authUrl!)}
            >
              <ExternalLink className="size-3.5" />
              Open Boat sign-in
            </Button>
          )}
        </div>
      )}

      {boatAuthState?.phase === "error" && boatAuthState.error && (
        <p role="alert" className="text-sm font-normal text-destructive">
          {boatAuthState.error}
        </p>
      )}

      {boatConnected && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-normal text-muted-foreground">
          <p>
            Auth:{" "}
            {boatCredentials?.mode === "oauth"
              ? "Sign in with Boat (OAuth · encrypted)"
              : boatCredentials?.source === "env"
                ? "BOAT_API_KEY environment"
                : "Saved Boat API key"}
            {boatCredentials?.preview ? (
              <>
                {" · "}
                <span className="font-mono">{boatCredentials.preview}</span>
              </>
            ) : null}
            {boatSandboxes.length > 0
              ? ` · ${boatSandboxes.length} ${boatSandboxes.length === 1 ? "sandbox" : "sandboxes"} available`
              : ""}
          </p>
          {boatProviderAvailable && (
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onAddBoatSandbox}>
              <Plus className="size-3.5" />
              Add Boat sandbox
            </Button>
          )}
        </div>
      )}

      {boatFeedback && (
        <p
          role={boatFeedback.kind === "error" ? "alert" : "status"}
          className={cn(
            "text-sm font-normal",
            boatFeedback.kind === "error" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {boatFeedback.text}
        </p>
      )}

      {showBoatKeyForm && (
        <form
          onSubmit={(event) => void handleSaveBoatApiKey(event)}
          className="grid gap-3 rounded-lg bg-muted/30 p-3 sm:grid-cols-[minmax(0,1fr)_auto]"
        >
          <label htmlFor={`${formId}-boat-key`} className="space-y-1 text-sm">
            <span className="text-muted-foreground">Boat API key</span>
            <input
              id={`${formId}-boat-key`}
              type="password"
              className={cn(fieldClass, "font-mono")}
              value={boatApiKey}
              onChange={(event) => setBoatApiKey(event.currentTarget.value)}
              placeholder="boat_..."
              autoComplete="off"
              required
            />
          </label>
          <div className="flex items-end">
            <Button type="submit" size="sm" disabled={savingCredentials || !boatApiKey.trim()}>
              {savingCredentials ? "Verifying…" : "Connect"}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
