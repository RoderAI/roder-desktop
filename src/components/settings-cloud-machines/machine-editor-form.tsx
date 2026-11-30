import { Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type {
  BlaxelSandboxSummary,
  BlaxelWorkspaceInfo,
  BoatSandboxSummary,
  CloudProviderCredentialStatus,
  CloudRunnerProvider,
  SshConfigHostEntry,
  TailscalePeerSummary,
} from "@/lib/cloud-machines";
import { machineProviderHelp } from "@/lib/cloud-machine-providers";
import { cn } from "@/lib/utils";
import { BlaxelMachineFields } from "./blaxel-machine-fields";
import { BoatMachineFields } from "./boat-machine-fields";
import { fieldClass } from "./machine-config";
import { SshMachineFields } from "./ssh-machine-fields";
import { TailscaleMachineFields } from "./tailscale-machine-fields";
import type { CloudMachineEditorController } from "./use-cloud-machine-editor";

type MachineEditorFormProps = {
  formId: string;
  hidden: boolean;
  cloudSupported: boolean;
  busy: boolean;
  savingCredentials: boolean;
  loadingSandboxes: boolean;
  providers: CloudRunnerProvider[];
  selectedProviderCredential: CloudProviderCredentialStatus | null;
  boatConnected: boolean;
  boatAuthInProgress: boolean;
  boatSandboxes: BoatSandboxSummary[];
  blaxelConnected: boolean;
  blaxelSandboxes: BlaxelSandboxSummary[];
  blaxelWorkspaces: BlaxelWorkspaceInfo[];
  effectiveBlaxelWorkspace: string;
  tailscaleConfigured: boolean;
  tailscalePeers: TailscalePeerSummary[];
  sshConfigHosts: SshConfigHostEntry[];
  sshIdentityFiles: string[];
  canStartBoatOAuth: boolean;
  canSaveProviderToken: boolean;
  editor: CloudMachineEditorController;
  onRefreshBoatSandboxes?: () => Promise<void>;
  onRefreshBlaxelSandboxes?: (workspace?: string) => Promise<void>;
  onRefreshSsh?: () => Promise<void>;
  onRefreshTailscale?: () => Promise<void>;
  onStartBoatSignInFromEditor: () => void;
  onSaveGenericToken: (providerId: string, token: string) => Promise<boolean>;
};

export function MachineEditorForm({
  formId,
  hidden,
  cloudSupported,
  busy,
  savingCredentials,
  loadingSandboxes,
  providers,
  selectedProviderCredential,
  boatConnected,
  boatAuthInProgress,
  boatSandboxes,
  blaxelConnected,
  blaxelSandboxes,
  blaxelWorkspaces,
  effectiveBlaxelWorkspace,
  tailscaleConfigured,
  tailscalePeers,
  sshConfigHosts,
  sshIdentityFiles,
  canStartBoatOAuth,
  canSaveProviderToken,
  editor,
  onRefreshBoatSandboxes,
  onRefreshBlaxelSandboxes,
  onRefreshSsh,
  onRefreshTailscale,
  onStartBoatSignInFromEditor,
  onSaveGenericToken,
}: MachineEditorFormProps): React.JSX.Element {
  const [providerTokenInput, setProviderTokenInput] = useState("");
  const { selectedProvider, isBoatSelected, isBlaxelSelected, isTailscaleSelected, isSshSelected } = editor;
  const providerHelp = machineProviderHelp(selectedProvider?.provider_id ?? "");

  async function handleSaveTokenClick(): Promise<void> {
    if (!selectedProvider || !providerTokenInput.trim()) return;
    const saved = await onSaveGenericToken(selectedProvider.provider_id, providerTokenInput.trim());
    if (saved) {
      setProviderTokenInput("");
    }
  }

  return (
    <form
      id={`${formId}-editor`}
      hidden={hidden}
      onSubmit={(event) => void editor.addMachine(event)}
      className="space-y-4 border-t border-border px-5 py-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-medium">{editor.editingId ? "Edit cloud machine" : "Add a cloud machine"}</h2>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy || editor.creatingSandbox}
          onClick={editor.resetForm}
        >
          Cancel
        </Button>
      </div>
      {providers.length === 0 && (
        <p className="text-base text-muted-foreground" role="status">
          {busy
            ? "Loading remote runner providers..."
            : "No remote runner providers available. Connect to the app-server and refresh to discover supported providers."}
        </p>
      )}
      <fieldset disabled={!cloudSupported || busy || providers.length === 0} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label htmlFor={`${formId}-name`} className="space-y-1.5 text-base">
            <span>Machine name</span>
            <input
              id={`${formId}-name`}
              className={fieldClass}
              value={editor.name}
              onChange={(event) => editor.setName(event.currentTarget.value)}
              placeholder={
                isBoatSelected
                  ? "my-boat-dev"
                  : isBlaxelSelected
                    ? "roder-remote-dev"
                    : isSshSelected
                      ? "hetzner-prod"
                      : isTailscaleSelected
                        ? "devbox"
                        : "Development sandbox"
              }
              required={!isBoatSelected && !isBlaxelSelected && !isTailscaleSelected && !isSshSelected}
            />
          </label>
          <label htmlFor={`${formId}-provider`} className="space-y-1.5 text-base">
            <span>Runner provider</span>
            <select
              id={`${formId}-provider`}
              className={fieldClass}
              value={selectedProvider?.provider_id ?? ""}
              onChange={(event) => editor.applyProviderSelection(event.currentTarget.value)}
            >
              {providers.map((provider) => (
                <option key={provider.provider_id} value={provider.provider_id}>
                  {provider.provider_id}
                </option>
              ))}
            </select>
          </label>
        </div>

        {isBoatSelected ? (
          <BoatMachineFields
            formId={formId}
            boatMode={editor.boatDraft.mode}
            boatConnected={boatConnected}
            boatAuthInProgress={boatAuthInProgress}
            savingCredentials={savingCredentials}
            loadingSandboxes={loadingSandboxes}
            boatSandboxes={boatSandboxes}
            selectedBoatSandboxId={editor.boatDraft.selectedSandboxId}
            selectedBoatSandbox={editor.selectedBoatSandbox}
            boatSandboxActionId={editor.boatSandboxActionId}
            newBoatSandboxName={editor.boatDraft.newSandboxName}
            newBoatSandboxSize={editor.boatDraft.newSandboxSize}
            newBoatSandboxEnvironment={editor.boatDraft.newSandboxEnvironment}
            boatTailscaleEnabled={editor.boatDraft.tailscaleEnabled}
            tailscaleConfigured={tailscaleConfigured}
            canStartOAuth={canStartBoatOAuth}
            onRefreshBoatSandboxes={onRefreshBoatSandboxes}
            onChangeMode={(mode) => editor.updateBoatDraft({ mode })}
            onStartSignIn={onStartBoatSignInFromEditor}
            onSelectExistingSandbox={(nextId) => {
              const picked = boatSandboxes.find((entry) => entry.id === nextId);
              editor.updateBoatDraft({ selectedSandboxId: nextId });
              if (!editor.name.trim() && (picked?.name || nextId)) editor.setName(picked?.name || nextId);
              const nextWorkspace = editor.workspace.trim() || "/home/user";
              if (!editor.workspace.trim()) editor.setWorkspace(nextWorkspace);
              editor.syncBoatGuidedConfig(nextId, picked?.name ?? "", nextWorkspace);
            }}
            onChangeManualSandboxId={(nextId) => {
              editor.updateBoatDraft({ selectedSandboxId: nextId });
              editor.syncBoatGuidedConfig(nextId, "", editor.workspace.trim() || "/home/user");
            }}
            onLifecycleAction={editor.handleBoatSandboxLifecycle}
            onChangeNewSandboxName={(next) => {
              editor.updateBoatDraft({ newSandboxName: next });
              if (!editor.name.trim() || editor.name === editor.boatDraft.newSandboxName) {
                editor.setName(next);
              }
              if (!editor.workspace.trim()) editor.setWorkspace("/home/user");
            }}
            onChangeNewSandboxSize={(newSandboxSize) => editor.updateBoatDraft({ newSandboxSize })}
            onChangeNewSandboxEnvironment={(newSandboxEnvironment) => editor.updateBoatDraft({ newSandboxEnvironment })}
            onToggleTailscale={(nextEnabled) => {
              editor.updateBoatDraft({ tailscaleEnabled: nextEnabled });
              if (editor.boatDraft.selectedSandboxId) {
                editor.syncBoatGuidedConfig(
                  editor.boatDraft.selectedSandboxId,
                  editor.selectedBoatSandbox?.name ?? "",
                  editor.workspace,
                  nextEnabled,
                );
              }
            }}
          />
        ) : isBlaxelSelected ? (
          <BlaxelMachineFields
            formId={formId}
            blaxelMode={editor.blaxelDraft.mode}
            blaxelConnected={blaxelConnected}
            loadingSandboxes={loadingSandboxes}
            blaxelSandboxes={blaxelSandboxes}
            blaxelWorkspaces={blaxelWorkspaces}
            effectiveBlaxelWorkspace={effectiveBlaxelWorkspace}
            selectedSandboxName={editor.blaxelDraft.selectedSandboxName}
            newSandboxName={editor.blaxelDraft.newSandboxName}
            newSandboxImage={editor.blaxelDraft.newSandboxImage}
            newSandboxMemory={editor.blaxelDraft.newSandboxMemory}
            blaxelTailscaleEnabled={editor.blaxelDraft.tailscaleEnabled}
            tailscaleConfigured={tailscaleConfigured}
            onRefreshBlaxelSandboxes={onRefreshBlaxelSandboxes}
            onChangeMode={(mode) => editor.updateBlaxelDraft({ mode })}
            onSelectExistingSandbox={(nextSandbox) => {
              editor.updateBlaxelDraft({ selectedSandboxName: nextSandbox });
              if (!editor.name.trim() && nextSandbox) editor.setName(nextSandbox);
              const nextWorkspace = editor.workspace.trim() || "/workspace";
              if (!editor.workspace.trim()) editor.setWorkspace(nextWorkspace);
              editor.syncBlaxelGuidedConfig(nextSandbox, nextWorkspace);
            }}
            onChangeManualSandboxName={(nextSandbox) => {
              editor.updateBlaxelDraft({ selectedSandboxName: nextSandbox });
              editor.syncBlaxelGuidedConfig(nextSandbox, editor.workspace.trim() || "/workspace");
            }}
            onChangeNewSandboxName={(next) => {
              editor.updateBlaxelDraft({ newSandboxName: next });
              if (!editor.name.trim() || editor.name === editor.blaxelDraft.newSandboxName) {
                editor.setName(next);
              }
              if (!editor.workspace.trim()) editor.setWorkspace("/workspace");
            }}
            onChangeNewSandboxImage={(newSandboxImage) => editor.updateBlaxelDraft({ newSandboxImage })}
            onChangeNewSandboxMemory={(newSandboxMemory) => editor.updateBlaxelDraft({ newSandboxMemory })}
            onToggleTailscale={(nextEnabled) => {
              editor.updateBlaxelDraft({ tailscaleEnabled: nextEnabled });
              if (editor.blaxelDraft.selectedSandboxName) {
                editor.syncBlaxelGuidedConfig(editor.blaxelDraft.selectedSandboxName, editor.workspace, nextEnabled);
              }
            }}
          />
        ) : isSshSelected ? (
          <SshMachineFields
            formId={formId}
            sshQuickTarget={editor.sshQuickTarget}
            sshHost={editor.sshFields.host}
            sshUser={editor.sshFields.user}
            sshPort={editor.sshFields.port}
            sshIdentityFile={editor.sshFields.identityFile}
            sshProxyJump={editor.sshFields.proxyJump}
            sshTailscaleEnabled={editor.sshFields.tailscaleTunnel}
            sshConfigHosts={sshConfigHosts}
            sshIdentityFiles={sshIdentityFiles}
            tailscaleConfigured={tailscaleConfigured}
            onRefreshSsh={onRefreshSsh}
            onChangeQuickTarget={editor.handleSshQuickTargetChange}
            onImportSshConfigHost={editor.importSshConfigHost}
            onChangeHost={(host) => editor.updateSshFields({ host })}
            onChangeUser={(user) => editor.updateSshFields({ user })}
            onChangePort={(port) => editor.updateSshFields({ port })}
            onChangeIdentityFile={(identityFile) => editor.updateSshFields({ identityFile })}
            onChangeProxyJump={(proxyJump) => editor.updateSshFields({ proxyJump })}
            onToggleTailscale={(tailscaleTunnel) => editor.updateSshFields({ tailscaleTunnel })}
          />
        ) : isTailscaleSelected ? (
          <TailscaleMachineFields
            formId={formId}
            tailscalePeers={tailscalePeers}
            tailscalePeerHost={editor.tailscaleFields.host}
            tailscalePeerIp={editor.tailscaleFields.ip}
            tailscaleSshUser={editor.tailscaleFields.user}
            tailscaleSshPort={editor.tailscaleFields.port}
            onRefreshTailscale={onRefreshTailscale}
            onSelectPeer={editor.handleSelectTailscalePeer}
            onChangeHost={(host) => editor.updateTailscaleFields({ host })}
            onChangeIp={(ip) => editor.updateTailscaleFields({ ip })}
            onChangeSshUser={(user) => editor.updateTailscaleFields({ user })}
            onChangeSshPort={(port) => editor.updateTailscaleFields({ port })}
          />
        ) : (
          <>
            {selectedProvider?.setup_hint && (
              <p className="whitespace-pre-wrap break-words rounded-lg bg-muted/30 p-3 text-sm text-muted-foreground">
                {selectedProvider.setup_hint}
              </p>
            )}
            {selectedProvider && (
              <div className="space-y-2 rounded-lg bg-muted/30 p-3 text-sm text-muted-foreground">
                <p>{providerHelp.description}</p>
                {providerHelp.environment.length > 0 && (
                  <div className="space-y-2">
                    <p>
                      App-server environment: <span className="font-mono">{providerHelp.environment.join(", ")}</span>
                    </p>
                    {selectedProviderCredential && canSaveProviderToken && (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="password"
                          aria-label={`${selectedProvider.provider_id} token`}
                          className={cn(fieldClass, "max-w-xs font-mono")}
                          value={providerTokenInput}
                          onChange={(event) => setProviderTokenInput(event.currentTarget.value)}
                          placeholder={
                            selectedProviderCredential.configured
                              ? `Saved (${selectedProviderCredential.preview ?? "configured"})`
                              : `Save ${providerHelp.environment[0]}`
                          }
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={savingCredentials || !providerTokenInput.trim()}
                          onClick={() => void handleSaveTokenClick()}
                        >
                          Save key
                        </Button>
                      </div>
                    )}
                  </div>
                )}
                <div className="flex items-center justify-between gap-3">
                  <span>Non-secret configuration example</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      if (editor.configText.trim() === "{}" || editor.configText.trim() === "") {
                        editor.setConfigText(JSON.stringify(providerHelp.config, null, 2));
                      }
                    }}
                    disabled={editor.configText.trim() !== "{}" && editor.configText.trim() !== ""}
                  >
                    Use example
                  </Button>
                </div>
                <pre className="overflow-x-auto font-mono text-sm">{JSON.stringify(providerHelp.config, null, 2)}</pre>
                <p>Examples need your machine names and gateway addresses. They do not verify a connection.</p>
              </div>
            )}
          </>
        )}

        <label htmlFor={`${formId}-workspace`} className="block space-y-1.5 text-base">
          <span>Remote workspace path</span>
          <input
            id={`${formId}-workspace`}
            className={cn(fieldClass, "font-mono")}
            value={editor.workspace}
            onChange={(event) => {
              const next = event.currentTarget.value;
              editor.setWorkspace(next);
              if (isBoatSelected && editor.boatDraft.selectedSandboxId) {
                editor.syncBoatGuidedConfig(
                  editor.boatDraft.selectedSandboxId,
                  editor.selectedBoatSandbox?.name ?? "",
                  next,
                );
              } else if (isBlaxelSelected && editor.blaxelDraft.selectedSandboxName) {
                editor.syncBlaxelGuidedConfig(editor.blaxelDraft.selectedSandboxName, next);
              }
            }}
            placeholder={isBoatSelected ? "/home/user" : isBlaxelSelected ? "/workspace" : "/workspace/project"}
            required={!isBoatSelected && !isBlaxelSelected}
          />
          <span className="block text-sm text-muted-foreground">
            An existing directory on the remote machine, not a folder on this computer.
          </span>
        </label>

        {isBoatSelected || isBlaxelSelected || isTailscaleSelected || isSshSelected ? (
          <details className="rounded-lg border border-border p-3">
            <summary className="cursor-pointer text-base">Advanced provider configuration (JSON)</summary>
            <div className="mt-3 space-y-2">
              <label htmlFor={`${formId}-config`} className="block space-y-1.5 text-base">
                <span>Non-secret provider configuration (JSON)</span>
                <textarea
                  id={`${formId}-config`}
                  className={cn(fieldClass, "min-h-24 resize-y font-mono")}
                  value={editor.configText}
                  onChange={(event) => editor.setConfigText(event.currentTarget.value)}
                  spellCheck={false}
                  aria-describedby={`${formId}-config-help`}
                />
              </label>
              <p id={`${formId}-config-help`} className="text-sm text-muted-foreground">
                Configuration is stored in thread metadata. Never enter passwords, API keys, or tokens here. Supply
                credentials through the app-server environment.
              </p>
            </div>
          </details>
        ) : (
          <>
            <label htmlFor={`${formId}-config`} className="block space-y-1.5 text-base">
              <span>Non-secret provider configuration (JSON)</span>
              <textarea
                id={`${formId}-config`}
                className={cn(fieldClass, "min-h-24 resize-y font-mono")}
                value={editor.configText}
                onChange={(event) => editor.setConfigText(event.currentTarget.value)}
                spellCheck={false}
                aria-describedby={`${formId}-config-help`}
              />
            </label>
            <p id={`${formId}-config-help`} className="text-sm text-muted-foreground">
              Configuration is stored in thread metadata. Never enter passwords, API keys, or tokens here. Supply
              credentials through the app-server environment.
            </p>
          </>
        )}

        <details className="rounded-lg border border-border p-3">
          <summary className="cursor-pointer text-base">Additional read roots</summary>
          <label htmlFor={`${formId}-roots`} className="mt-3 block space-y-1.5 text-base">
            <span>Remote paths (one per line)</span>
            <textarea
              id={`${formId}-roots`}
              className={cn(fieldClass, "min-h-16 resize-y font-mono")}
              value={editor.readRoots}
              onChange={(event) => editor.setReadRoots(event.currentTarget.value)}
              spellCheck={false}
              placeholder="/shared/reference"
            />
          </label>
        </details>
        <Button type="submit" size="sm" disabled={!editor.canSubmit || editor.creatingSandbox}>
          {(editor.boatDraft.mode === "create" && isBoatSelected) ||
          (editor.blaxelDraft.mode === "create" && isBlaxelSelected) ? (
            <>
              <Plus className="size-3.5" />
              {editor.creatingSandbox ? "Provisioning sandbox…" : "Create sandbox & save machine"}
            </>
          ) : editor.editingId ? (
            "Save changes"
          ) : (
            "Add machine"
          )}
        </Button>
      </fieldset>
    </form>
  );
}
