import { Cloud, RefreshCw } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { WINDOWS_CLOUD_MACHINES_NOTICE } from "@/lib/cloud-machines";
import { cn } from "@/lib/utils";
import { useCloudMachinesStore } from "@/stores/cloud-machines-store";
import { BlaxelConnectionCard } from "./settings-cloud-machines/blaxel-connection-card";
import { BoatConnectionCard } from "./settings-cloud-machines/boat-connection-card";
import { formatBoatAccountLabel, type FeedbackMessage } from "./settings-cloud-machines/machine-config";
import { MachineEditorForm } from "./settings-cloud-machines/machine-editor-form";
import { RunnerProvidersSection } from "./settings-cloud-machines/runner-providers-section";
import { SavedMachinesList } from "./settings-cloud-machines/saved-machines-list";
import { SshConnectionCard } from "./settings-cloud-machines/ssh-connection-card";
import { TailscaleConnectionCard } from "./settings-cloud-machines/tailscale-connection-card";
import { useCloudMachineEditor } from "./settings-cloud-machines/use-cloud-machine-editor";

export function SettingsCloudMachinesPanel(): React.JSX.Element {
  const machines = useCloudMachinesStore((state) => state.machines);
  const providers = useCloudMachinesStore((state) => state.providers);
  const credentialStatuses = useCloudMachinesStore((state) => state.credentialStatuses) ?? [];
  const blaxelCli = useCloudMachinesStore((state) => state.blaxelCli) ?? null;
  const blaxelWorkspaces = useCloudMachinesStore((state) => state.blaxelWorkspaces) ?? [];
  const blaxelSandboxes = useCloudMachinesStore((state) => state.blaxelSandboxes) ?? [];
  const blaxelActiveWorkspace = useCloudMachinesStore((state) => state.blaxelActiveWorkspace) ?? null;
  const boatCredentials = useCloudMachinesStore((state) => state.boatCredentials) ?? null;
  const boatAuthState = useCloudMachinesStore((state) => state.boatAuthState) ?? null;
  const boatSandboxes = useCloudMachinesStore((state) => state.boatSandboxes) ?? [];
  const localTailscale = useCloudMachinesStore((state) => state.localTailscale) ?? null;
  const tailscaleCredentials = useCloudMachinesStore((state) => state.tailscaleCredentials) ?? null;
  const localSsh = useCloudMachinesStore((state) => state.localSsh) ?? null;
  const loadingSandboxes = useCloudMachinesStore((state) => state.loadingSandboxes) ?? false;
  const savingCredentials = useCloudMachinesStore((state) => state.savingCredentials) ?? false;
  const busy = useCloudMachinesStore((state) => state.busy);
  const error = useCloudMachinesStore((state) => state.error);
  const refresh = useCloudMachinesStore((state) => state.refresh);
  const refreshBoatSandboxes = useCloudMachinesStore((state) => state.refreshBoatSandboxes);
  const startBoatOAuth = useCloudMachinesStore((state) => state.startBoatOAuth);
  const cancelBoatOAuth = useCloudMachinesStore((state) => state.cancelBoatOAuth);
  const saveBoatApiKey = useCloudMachinesStore((state) => state.saveBoatApiKey);
  const createBoatSandbox = useCloudMachinesStore((state) => state.createBoatSandbox);
  const stopBoatSandbox = useCloudMachinesStore((state) => state.stopBoatSandbox);
  const resumeBoatSandbox = useCloudMachinesStore((state) => state.resumeBoatSandbox);
  const refreshTailscale = useCloudMachinesStore((state) => state.refreshTailscale);
  const refreshSsh = useCloudMachinesStore((state) => state.refreshSsh);
  const refreshBlaxelSandboxes = useCloudMachinesStore((state) => state.refreshBlaxelSandboxes);
  const importBlaxelCli = useCloudMachinesStore((state) => state.importBlaxelCli);
  const saveBlaxelCredentials = useCloudMachinesStore((state) => state.saveBlaxelCredentials);
  const saveTailscaleAuthKey = useCloudMachinesStore((state) => state.saveTailscaleAuthKey);
  const saveTailscaleOAuth = useCloudMachinesStore((state) => state.saveTailscaleOAuth);
  const setTailscaleSandboxPreference = useCloudMachinesStore((state) => state.setTailscaleSandboxPreference);
  const saveProviderToken = useCloudMachinesStore((state) => state.saveProviderToken);
  const clearProviderCredentials = useCloudMachinesStore((state) => state.clearProviderCredentials);
  const createBlaxelSandbox = useCloudMachinesStore((state) => state.createBlaxelSandbox);
  const save = useCloudMachinesStore((state) => state.save);
  const remove = useCloudMachinesStore((state) => state.remove);

  const [view, setView] = useState<"machines" | "connections">("machines");
  const [boatFeedback, setBoatFeedback] = useState<FeedbackMessage | null>(null);
  const [credentialFeedback, setCredentialFeedback] = useState<FeedbackMessage | null>(null);

  const formId = useId();
  const boatProviderAvailable = providers.some((provider) => provider.provider_id === "boat");
  const blaxelProviderAvailable = providers.some((provider) => provider.provider_id === "blaxel");
  const tailscaleProviderAvailable = providers.some((provider) => provider.provider_id === "tailscale");
  const sshProviderAvailable = providers.some((provider) => provider.provider_id === "ssh");
  const boatCredential = credentialStatuses.find((entry) => entry.providerId === "boat") ?? null;
  const boatConnected = Boolean(boatCredentials?.configured || boatCredential?.configured);
  const boatAuthInProgress = boatAuthState?.phase === "awaiting-browser" || boatAuthState?.phase === "exchanging";
  const boatAccountLabel = formatBoatAccountLabel(boatCredentials);
  const blaxelCredential = credentialStatuses.find((entry) => entry.providerId === "blaxel") ?? null;
  const blaxelConnected = Boolean(blaxelCredential?.configured);
  const tailscaleConfigured = Boolean(tailscaleCredentials?.configured);
  const tailscalePeers = localTailscale?.peers ?? [];
  const sshConfigHosts = localSsh?.hosts ?? [];
  const sshIdentityFiles = localSsh?.identityFiles ?? [];
  const onlineTailscalePeerCount = tailscalePeers.filter((peer) => peer.online).length;
  const cloudSupported = typeof window === "undefined" || window.roderDesktop?.platform !== "win32";
  const effectiveBlaxelWorkspace = blaxelActiveWorkspace || blaxelCredential?.workspace || blaxelCli?.workspace || "";

  const editor = useCloudMachineEditor({
    formId,
    cloudSupported,
    providers,
    boatProviderAvailable,
    boatConnected,
    blaxelProviderAvailable,
    effectiveBlaxelWorkspace,
    boatSandboxes,
    tailscaleConfigured,
    tailscaleCredentials,
    tailscalePeers,
    onSwitchToMachinesView: () => setView("machines"),
    save,
    createBoatSandbox,
    stopBoatSandbox,
    resumeBoatSandbox,
    createBlaxelSandbox,
  });

  const selectedProviderCredential = editor.selectedProvider
    ? (credentialStatuses.find((entry) => entry.providerId === editor.selectedProvider?.provider_id) ?? null)
    : null;

  useMountEffect(() => {
    void refresh().catch(() => {
      // The store exposes discovery errors without losing saved profiles.
    });
  });

  async function handleStartBoatOAuth(): Promise<void> {
    if (!startBoatOAuth) return;
    setBoatFeedback(null);
    try {
      await startBoatOAuth();
    } catch (cause) {
      setBoatFeedback({
        kind: "error",
        text: cause instanceof Error ? cause.message : "Could not start Boat sign-in.",
      });
    }
  }

  async function handleCancelBoatOAuth(): Promise<void> {
    if (!cancelBoatOAuth) return;
    setBoatFeedback(null);
    try {
      await cancelBoatOAuth();
    } catch (cause) {
      setBoatFeedback({
        kind: "error",
        text: cause instanceof Error ? cause.message : "Could not cancel Boat sign-in.",
      });
    }
  }

  async function handleClearCredentials(targetProviderId: string): Promise<void> {
    if (!clearProviderCredentials) return;
    setCredentialFeedback(null);
    try {
      await clearProviderCredentials(targetProviderId);
      setCredentialFeedback({
        kind: "info",
        text: `Disconnected ${targetProviderId} credentials.`,
      });
    } catch (cause) {
      setCredentialFeedback({
        kind: "error",
        text: cause instanceof Error ? cause.message : "Could not disconnect credentials.",
      });
    }
  }

  async function handleSaveGenericToken(targetProviderId: string, token: string): Promise<boolean> {
    if (!saveProviderToken) return false;
    setCredentialFeedback(null);
    try {
      await saveProviderToken(targetProviderId, token);
      setCredentialFeedback({
        kind: "info",
        text: `Saved encrypted ${targetProviderId} credentials and refreshed the engine.`,
      });
      return true;
    } catch (cause) {
      setCredentialFeedback({
        kind: "error",
        text: cause instanceof Error ? cause.message : "Could not save provider token.",
      });
      return false;
    }
  }

  return (
    <section className="rounded-xl bg-card shadow-sm ring-1 ring-border/70">
      <header className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
        <div>
          <h1 className="flex items-center gap-2 text-base font-medium">
            <Cloud className="size-4" />
            Cloud Machines
          </h1>
          <p className="mt-1 text-base text-muted-foreground">
            Connect remote sandboxes so agents, files, terminal, search, and git review work natively on remote
            machines.
          </p>
        </div>
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => void refresh().catch(() => {})}>
          <RefreshCw className={cn("size-3.5", busy && "animate-spin")} />
          Refresh
        </Button>
      </header>

      <nav aria-label="Cloud machine settings" className="flex gap-1 border-b border-border px-5 py-2">
        {(["machines", "connections"] as const).map((item) => (
          <Button
            key={item}
            type="button"
            size="sm"
            variant="ghost"
            className={cn(view === item && "bg-accent/60")}
            aria-pressed={view === item}
            onClick={() => setView(item)}
          >
            {item === "machines" ? "Machines" : "Connections"}
          </Button>
        ))}
      </nav>

      {((error && (credentialFeedback?.kind !== "error" || credentialFeedback.text !== error)) || editor.formError) && (
        <div role="alert" className="border-b border-border px-5 py-3 text-base text-destructive">
          {editor.formError || error}
        </div>
      )}

      {editor.formNotice && (
        <div role="status" className="border-b border-border bg-muted/30 px-5 py-2.5 text-sm text-foreground">
          {editor.formNotice}
        </div>
      )}

      {cloudSupported && (boatProviderAvailable || boatConnected || boatAuthInProgress) && (
        <BoatConnectionCard
          hidden={view !== "connections"}
          formId={formId}
          busy={busy}
          savingCredentials={savingCredentials}
          boatProviderAvailable={boatProviderAvailable}
          boatConnected={boatConnected}
          boatAuthInProgress={boatAuthInProgress}
          boatAccountLabel={boatAccountLabel}
          boatCredentials={boatCredentials}
          boatAuthState={boatAuthState}
          boatSandboxes={boatSandboxes}
          boatFeedback={boatFeedback}
          canStartOAuth={typeof startBoatOAuth === "function"}
          onStartOAuth={handleStartBoatOAuth}
          onCancelOAuth={handleCancelBoatOAuth}
          onSaveApiKey={saveBoatApiKey}
          onSignOut={() => handleClearCredentials("boat")}
          onFeedback={setBoatFeedback}
          onAddBoatSandbox={() => {
            editor.applyProviderSelection("boat");
            editor.openMachineForm("name");
          }}
        />
      )}

      {cloudSupported && blaxelProviderAvailable && (
        <BlaxelConnectionCard
          hidden={view !== "connections"}
          formId={formId}
          savingCredentials={savingCredentials}
          blaxelConnected={blaxelConnected}
          blaxelCredential={blaxelCredential}
          blaxelCli={blaxelCli}
          blaxelSandboxes={blaxelSandboxes}
          effectiveBlaxelWorkspace={effectiveBlaxelWorkspace}
          credentialFeedback={credentialFeedback}
          onImportBlaxelCli={importBlaxelCli}
          onSaveBlaxelCredentials={saveBlaxelCredentials}
          onDisconnect={() => handleClearCredentials("blaxel")}
          onFeedback={setCredentialFeedback}
        />
      )}

      {cloudSupported && (tailscaleProviderAvailable || localTailscale?.installed || tailscaleConfigured) && (
        <TailscaleConnectionCard
          hidden={view !== "connections"}
          formId={formId}
          savingCredentials={savingCredentials}
          localTailscale={localTailscale}
          tailscaleCredentials={tailscaleCredentials}
          tailscaleConfigured={tailscaleConfigured}
          onlineTailscalePeerCount={onlineTailscalePeerCount}
          totalTailscalePeerCount={tailscalePeers.length}
          onRefreshTailscale={refreshTailscale}
          onSaveTailscaleOAuth={saveTailscaleOAuth}
          onSaveTailscaleAuthKey={saveTailscaleAuthKey}
          onSetTailscaleSandboxPreference={setTailscaleSandboxPreference}
          onClearProviderCredentials={clearProviderCredentials}
        />
      )}

      {cloudSupported && (sshProviderAvailable || localSsh?.installed) && (
        <SshConnectionCard
          hidden={view !== "connections"}
          busy={busy}
          localSsh={localSsh}
          sshConfigHosts={sshConfigHosts}
          sshIdentityFiles={sshIdentityFiles}
          sshProviderAvailable={sshProviderAvailable}
          onRefreshSsh={refreshSsh}
          onAddSshServer={() => {
            editor.applyProviderSelection("ssh");
            editor.openMachineForm("ssh-quick");
          }}
          onImportSshConfigHost={editor.importSshConfigHost}
        />
      )}

      <RunnerProvidersSection
        hidden={view !== "connections"}
        providers={providers}
        busy={busy}
        cloudSupported={cloudSupported}
        configText={editor.configText}
        onConfigureProvider={(targetProviderId) => {
          editor.applyProviderSelection(targetProviderId);
          editor.openMachineForm();
          document.getElementById(`${formId}-provider`)?.focus();
        }}
      />

      <SavedMachinesList
        hidden={view !== "machines"}
        machines={machines}
        providers={providers}
        busy={busy}
        cloudSupported={cloudSupported}
        showMachineForm={editor.showMachineForm}
        onOpenMachineForm={() => editor.openMachineForm()}
        onManageConnections={() => setView("connections")}
        onStartEditing={editor.startEditingMachine}
        onRemoveMachine={remove}
        onRemoved={(id) => {
          if (editor.editingId === id) editor.resetForm();
        }}
        onError={editor.setFormError}
      />

      {!cloudSupported && (
        <p className="px-5 pb-4 text-base text-muted-foreground" role="status">
          {WINDOWS_CLOUD_MACHINES_NOTICE}
        </p>
      )}

      <MachineEditorForm
        formId={formId}
        hidden={view !== "machines" || !editor.showMachineForm}
        cloudSupported={cloudSupported}
        busy={busy}
        savingCredentials={savingCredentials}
        loadingSandboxes={loadingSandboxes}
        providers={providers}
        selectedProviderCredential={selectedProviderCredential}
        boatConnected={boatConnected}
        boatAuthInProgress={boatAuthInProgress}
        boatSandboxes={boatSandboxes}
        blaxelConnected={blaxelConnected}
        blaxelSandboxes={blaxelSandboxes}
        blaxelWorkspaces={blaxelWorkspaces}
        effectiveBlaxelWorkspace={effectiveBlaxelWorkspace}
        tailscaleConfigured={tailscaleConfigured}
        tailscalePeers={tailscalePeers}
        sshConfigHosts={sshConfigHosts}
        sshIdentityFiles={sshIdentityFiles}
        canStartBoatOAuth={typeof startBoatOAuth === "function"}
        canSaveProviderToken={typeof saveProviderToken === "function"}
        editor={editor}
        onRefreshBoatSandboxes={refreshBoatSandboxes}
        onRefreshBlaxelSandboxes={refreshBlaxelSandboxes}
        onRefreshSsh={refreshSsh}
        onRefreshTailscale={refreshTailscale}
        onStartBoatSignInFromEditor={() => {
          setView("connections");
          void handleStartBoatOAuth();
        }}
        onSaveGenericToken={handleSaveGenericToken}
      />
    </section>
  );
}
