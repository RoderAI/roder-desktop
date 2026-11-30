import { useState } from "react";
import {
  parseQuickSshInput,
  WINDOWS_CLOUD_MACHINES_NOTICE,
  type BlaxelSandboxSummary,
  type BoatSandboxSize,
  type BoatSandboxSummary,
  type CloudMachineInput,
  type CloudRunnerProvider,
  type SshConfigHostEntry,
  type TailscaleCredentialStatus,
  type TailscalePeerSummary,
} from "@/lib/cloud-machines";
import { roderIpc } from "@/lib/roder-ipc";
import {
  buildBlaxelGuidedConfig,
  buildBoatGuidedConfig,
  buildSshGuidedConfig,
  buildTailscaleGuidedConfig,
  canSubmitMachineForm,
  DEFAULT_BLAXEL_DRAFT,
  DEFAULT_BOAT_DRAFT,
  DEFAULT_SSH_VALUES,
  DEFAULT_TAILSCALE_VALUES,
  parseSshDraftFromConfig,
  parseTailscaleDraftFromConfig,
  resolveBlaxelSubmission,
  resolveBoatSubmission,
  resolveGenericSubmission,
  resolveSelectedProvider,
  resolveSshSubmission,
  resolveTailscaleSubmission,
  type BlaxelDraft,
  type BoatDraft,
  type MachineSubmissionResult,
  type SshGuidedValues,
  type TailscaleGuidedValues,
} from "./machine-config";

type UseCloudMachineEditorOptions = {
  formId: string;
  cloudSupported: boolean;
  providers: CloudRunnerProvider[];
  boatProviderAvailable: boolean;
  boatConnected: boolean;
  blaxelProviderAvailable: boolean;
  effectiveBlaxelWorkspace: string;
  boatSandboxes: BoatSandboxSummary[];
  tailscaleConfigured: boolean;
  tailscaleCredentials: TailscaleCredentialStatus | null;
  tailscalePeers: TailscalePeerSummary[];
  onSwitchToMachinesView: () => void;
  save: (input: CloudMachineInput) => Promise<void>;
  createBoatSandbox?: (params: {
    name?: string;
    type?: BoatSandboxSize;
    environment?: string;
    workingDir?: string;
  }) => Promise<BoatSandboxSummary>;
  stopBoatSandbox?: (sandboxId: string) => Promise<void>;
  resumeBoatSandbox?: (sandboxId: string) => Promise<BoatSandboxSummary>;
  createBlaxelSandbox?: (params: {
    name: string;
    workspace?: string;
    image?: string;
    memory?: number;
    region?: string;
    workingDir?: string;
  }) => Promise<BlaxelSandboxSummary>;
};

export function useCloudMachineEditor(options: UseCloudMachineEditorOptions) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showMachineForm, setShowMachineForm] = useState(false);
  const [name, setName] = useState("");
  const [providerId, setProviderId] = useState("");
  const [workspace, setWorkspace] = useState("");
  const [readRoots, setReadRoots] = useState("");
  const [configText, setConfigText] = useState("{}");
  const [formError, setFormError] = useState("");
  const [formNotice, setFormNotice] = useState("");
  const [boatDraft, setBoatDraft] = useState<BoatDraft>(DEFAULT_BOAT_DRAFT);
  const [boatSandboxActionId, setBoatSandboxActionId] = useState<string | null>(null);
  const [blaxelDraft, setBlaxelDraft] = useState<BlaxelDraft>(DEFAULT_BLAXEL_DRAFT);
  const [creatingSandbox, setCreatingSandbox] = useState(false);
  const [tailscaleFields, setTailscaleFields] = useState<TailscaleGuidedValues>(DEFAULT_TAILSCALE_VALUES);
  const [sshQuickTarget, setSshQuickTarget] = useState("");
  const [sshFields, setSshFields] = useState<SshGuidedValues>(DEFAULT_SSH_VALUES);

  const selectedProvider = resolveSelectedProvider({
    providers: options.providers,
    providerId,
    boatProviderAvailable: options.boatProviderAvailable,
    boatConnected: options.boatConnected,
    blaxelProviderAvailable: options.blaxelProviderAvailable,
  });
  const isBoatSelected = selectedProvider?.provider_id === "boat";
  const isBlaxelSelected = selectedProvider?.provider_id === "blaxel";
  const isTailscaleSelected = selectedProvider?.provider_id === "tailscale";
  const isSshSelected = selectedProvider?.provider_id === "ssh";
  const selectedBoatSandbox = options.boatSandboxes.find((entry) => entry.id === boatDraft.selectedSandboxId) ?? null;

  function resetForm(): void {
    setShowMachineForm(false);
    setEditingId(null);
    setName("");
    setWorkspace("");
    setReadRoots("");
    setConfigText("{}");
    setBoatDraft(DEFAULT_BOAT_DRAFT);
    setBlaxelDraft((current) => ({ ...current, selectedSandboxName: "", tailscaleEnabled: true, newSandboxName: "" }));
    setTailscaleFields(DEFAULT_TAILSCALE_VALUES);
    setSshQuickTarget("");
    setSshFields(DEFAULT_SSH_VALUES);
    setFormError("");
  }

  function openMachineForm(focusField = "name"): void {
    options.onSwitchToMachinesView();
    setShowMachineForm(true);
    requestAnimationFrame(() => {
      const field = document.getElementById(`${options.formId}-${focusField}`);
      if (field && !field.matches(":disabled")) {
        field.focus();
      } else {
        document.getElementById(`${options.formId}-editor`)?.scrollIntoView({ block: "nearest" });
      }
    });
  }

  function syncSshGuidedConfig(next: SshGuidedValues): void {
    setConfigText(JSON.stringify(buildSshGuidedConfig(next, options.tailscaleConfigured), null, 2));
  }

  function updateSshFields(patch: Partial<SshGuidedValues>): void {
    const next = { ...sshFields, ...patch };
    setSshFields(next);
    syncSshGuidedConfig(next);
  }

  function syncTailscaleGuidedConfig(next: TailscaleGuidedValues): void {
    setConfigText(JSON.stringify(buildTailscaleGuidedConfig(next), null, 2));
  }

  function updateTailscaleFields(patch: Partial<TailscaleGuidedValues>): void {
    const next = { ...tailscaleFields, ...patch };
    setTailscaleFields(next);
    syncTailscaleGuidedConfig(next);
  }

  function updateBoatDraft(patch: Partial<BoatDraft>): void {
    setBoatDraft((current) => ({ ...current, ...patch }));
  }

  function updateBlaxelDraft(patch: Partial<BlaxelDraft>): void {
    setBlaxelDraft((current) => ({ ...current, ...patch }));
  }

  function syncBoatGuidedConfig(
    sandboxId: string,
    sandboxName: string,
    nextWorkspace: string,
    nextTailscale = boatDraft.tailscaleEnabled,
  ): void {
    const config = buildBoatGuidedConfig({
      sandboxId,
      sandboxName,
      workspace: nextWorkspace,
      tailscaleConfigured: options.tailscaleConfigured,
      tailscaleTunnel: nextTailscale,
    });
    setConfigText(JSON.stringify(config, null, 2));
  }

  function syncBlaxelGuidedConfig(
    sandboxName: string,
    nextWorkspace: string,
    nextTailscale = blaxelDraft.tailscaleEnabled,
  ): void {
    const config = buildBlaxelGuidedConfig({
      sandboxName,
      workspace: nextWorkspace,
      effectiveBlaxelWorkspace: options.effectiveBlaxelWorkspace,
      tailscaleConfigured: options.tailscaleConfigured,
      tailscaleTunnel: nextTailscale,
    });
    setConfigText(JSON.stringify(config, null, 2));
  }

  function importSshConfigHost(entry: SshConfigHostEntry): void {
    const nextSsh: SshGuidedValues = {
      host: entry.alias,
      user: entry.user ?? "",
      port: String(entry.port || 22),
      identityFile: entry.identityFile ?? "",
      proxyJump: entry.proxyJump ?? "",
      tailscaleTunnel: Boolean(
        options.tailscaleCredentials?.configured && options.tailscaleCredentials.preferForSandboxes,
      ),
    };
    setEditingId(null);
    setProviderId("ssh");
    setName(entry.alias);
    setSshQuickTarget("");
    setSshFields(nextSsh);
    if (!workspace.trim()) {
      setWorkspace(nextSsh.user === "root" ? "/root" : nextSsh.user ? `/home/${nextSsh.user}` : "/workspace");
    }
    setFormError("");
    setFormNotice(
      `Loaded "${entry.alias}" from ~/.ssh/config. Confirm the remote workspace path and click Add machine.`,
    );
    syncSshGuidedConfig(nextSsh);
    openMachineForm("workspace");
  }

  function applyProviderSelection(nextProviderId: string): void {
    setProviderId(nextProviderId);
    setFormError("");
    setFormNotice("");
    if (nextProviderId === "boat") {
      const nextWorkspace = !workspace.trim() || workspace.trim() === "/workspace" ? "/home/user" : workspace.trim();
      setWorkspace(nextWorkspace);
      syncBoatGuidedConfig(
        boatDraft.selectedSandboxId,
        selectedBoatSandbox?.name ?? "",
        nextWorkspace,
        boatDraft.tailscaleEnabled,
      );
    } else if (nextProviderId === "blaxel") {
      if (!workspace.trim()) setWorkspace("/workspace");
      setConfigText(
        JSON.stringify(
          {
            sandbox_name: blaxelDraft.selectedSandboxName || "",
            working_dir: workspace.trim() || "/workspace",
            ...(options.effectiveBlaxelWorkspace ? { workspace: options.effectiveBlaxelWorkspace } : {}),
            cleanup: "keep",
            ...(options.tailscaleConfigured && !blaxelDraft.tailscaleEnabled ? { tailscale_tunnel: false } : {}),
          },
          null,
          2,
        ),
      );
    } else if (nextProviderId === "ssh") {
      const defaultTs = Boolean(
        options.tailscaleCredentials?.configured && options.tailscaleCredentials.preferForSandboxes,
      );
      const nextSsh = { ...sshFields, tailscaleTunnel: defaultTs };
      setSshFields(nextSsh);
      syncSshGuidedConfig(nextSsh);
    } else if (nextProviderId === "tailscale") {
      syncTailscaleGuidedConfig(tailscaleFields);
    } else {
      setConfigText("{}");
    }
  }

  function handleSshQuickTargetChange(raw: string): void {
    const prevDerivedName = sshFields.host.split(".")[0] || sshFields.host;
    setSshQuickTarget(raw);
    const trimmedRaw = raw.trim();
    if (trimmedRaw === "s" || trimmedRaw === "ss" || trimmedRaw === "ssh") return;
    const parsed = parseQuickSshInput(raw);
    if (!parsed.host) return;
    const nextSsh: SshGuidedValues = {
      host: parsed.host,
      user: parsed.user ?? sshFields.user,
      port: parsed.port ? String(parsed.port) : sshFields.port,
      identityFile: parsed.identityFile ?? sshFields.identityFile,
      proxyJump: parsed.proxyJump ?? sshFields.proxyJump,
      tailscaleTunnel: sshFields.tailscaleTunnel,
    };
    setSshFields(nextSsh);
    if (!name.trim() || name === prevDerivedName) {
      setName(parsed.host.split(".")[0] || parsed.host);
    }
    syncSshGuidedConfig(nextSsh);
  }

  function handleSelectTailscalePeer(selectedIpOrDns: string): void {
    const peer = options.tailscalePeers.find(
      (entry) => entry.tailscaleIp === selectedIpOrDns || entry.dnsName === selectedIpOrDns,
    );
    if (!peer) return;
    if (!name.trim()) setName(peer.hostName);
    updateTailscaleFields({ host: peer.dnsName || peer.hostName, ip: peer.tailscaleIp });
  }

  async function handleCreateBoatSandbox(): Promise<BoatSandboxSummary | null> {
    if (!options.createBoatSandbox) return null;
    setCreatingSandbox(true);
    setFormError("");
    try {
      const targetWorkspace = workspace.trim() || "/home/user";
      const created = await options.createBoatSandbox({
        name: boatDraft.newSandboxName.trim() || undefined,
        type: boatDraft.newSandboxSize,
        environment: boatDraft.newSandboxEnvironment.trim() || undefined,
        workingDir: targetWorkspace,
      });
      updateBoatDraft({
        selectedSandboxId: created.id,
        mode: "existing",
        newSandboxName: "",
        newSandboxEnvironment: "",
      });
      if (!name.trim()) setName(created.name || created.id);
      if (!workspace.trim()) setWorkspace(targetWorkspace);
      syncBoatGuidedConfig(created.id, created.name ?? "", targetWorkspace);
      setFormNotice(`Boat sandbox "${created.name || created.id}" is ready.`);
      return created;
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Could not create Boat sandbox.");
      return null;
    } finally {
      setCreatingSandbox(false);
    }
  }

  async function handleBoatSandboxLifecycle(sandboxId: string, action: "stop" | "resume"): Promise<void> {
    setBoatSandboxActionId(sandboxId);
    setFormError("");
    try {
      if (action === "stop") {
        if (!options.stopBoatSandbox) return;
        await options.stopBoatSandbox(sandboxId);
        setFormNotice(`Stopped Boat sandbox "${sandboxId}".`);
      } else {
        if (!options.resumeBoatSandbox) return;
        const resumed = await options.resumeBoatSandbox(sandboxId);
        setFormNotice(`Resumed Boat sandbox "${resumed.name || resumed.id}".`);
      }
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : `Could not ${action} Boat sandbox.`);
    } finally {
      setBoatSandboxActionId(null);
    }
  }

  async function handleCreateSandbox(): Promise<string | null> {
    if (!options.createBlaxelSandbox) return null;
    const cleanName = blaxelDraft.newSandboxName.trim().toLowerCase();
    if (!cleanName) {
      setFormError("Enter a sandbox name (lowercase letters, numbers, and hyphens).");
      return null;
    }
    setCreatingSandbox(true);
    setFormError("");
    try {
      const targetWorkspace = workspace.trim() || "/workspace";
      const memory = Number.parseInt(blaxelDraft.newSandboxMemory.trim(), 10);
      const created = await options.createBlaxelSandbox({
        name: cleanName,
        workspace: options.effectiveBlaxelWorkspace || undefined,
        image: blaxelDraft.newSandboxImage.trim() || "blaxel/py-app:latest",
        memory: Number.isFinite(memory) && memory >= 512 ? memory : 4096,
        workingDir: targetWorkspace,
      });
      updateBlaxelDraft({ selectedSandboxName: created.name, mode: "existing", newSandboxName: "" });
      if (!name.trim()) setName(created.name);
      if (!workspace.trim()) setWorkspace(targetWorkspace);
      syncBlaxelGuidedConfig(created.name, targetWorkspace);
      setFormNotice(`Sandbox "${created.name}" is deployed and ready.`);
      return created.name;
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Could not create Blaxel sandbox.");
      return null;
    } finally {
      setCreatingSandbox(false);
    }
  }

  async function addMachine(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setFormError("");
    setFormNotice("");
    if (!options.cloudSupported) {
      setFormError(WINDOWS_CLOUD_MACHINES_NOTICE);
      return;
    }
    if (!selectedProvider) {
      setFormError("Select a runner provider first.");
      return;
    }

    let resolved: MachineSubmissionResult;
    if (isBoatSelected) {
      let sandboxId = boatDraft.selectedSandboxId;
      let sandboxName = selectedBoatSandbox?.name ?? "";
      if (boatDraft.mode === "create") {
        const created = await handleCreateBoatSandbox();
        if (!created) return;
        sandboxId = created.id;
        sandboxName = created.name ?? "";
      }
      resolved = resolveBoatSubmission({
        name,
        workspace,
        sandboxId,
        sandboxName,
        configText,
        tailscaleConfigured: options.tailscaleConfigured,
        tailscaleTunnel: boatDraft.tailscaleEnabled,
      });
    } else if (isBlaxelSelected) {
      let sandboxName = blaxelDraft.selectedSandboxName;
      if (blaxelDraft.mode === "create") {
        const created = await handleCreateSandbox();
        if (!created) return;
        sandboxName = created;
      }
      resolved = resolveBlaxelSubmission({
        name,
        workspace,
        sandboxName,
        effectiveBlaxelWorkspace: options.effectiveBlaxelWorkspace,
        configText,
        tailscaleConfigured: options.tailscaleConfigured,
        tailscaleTunnel: blaxelDraft.tailscaleEnabled,
      });
    } else if (isSshSelected) {
      resolved = resolveSshSubmission({
        name,
        workspace,
        ssh: sshFields,
        configText,
        tailscaleConfigured: options.tailscaleConfigured,
      });
    } else if (isTailscaleSelected) {
      resolved = resolveTailscaleSubmission({ name, workspace, tailscale: tailscaleFields, configText });
    } else {
      resolved = resolveGenericSubmission({ name, workspace, configText });
    }

    if (!resolved.ok) {
      setFormError(resolved.error);
      return;
    }

    try {
      await options.save({
        ...(editingId ? { id: editingId } : {}),
        name: resolved.name,
        providerId: selectedProvider.provider_id,
        workspace: resolved.workspace,
        config: resolved.config,
        readRoots: readRoots
          .split("\n")
          .map((root) => root.trim())
          .filter(Boolean),
      });
      setFormNotice(editingId ? `Updated "${resolved.name}".` : `Saved "${resolved.name}".`);
      resetForm();
    } catch {
      setFormError("Could not save the machine. Check the connection and provider configuration, then try again.");
    }
  }

  async function startEditingMachine(id: string): Promise<void> {
    setFormError("");
    setFormNotice("");
    try {
      const { machine } = await roderIpc.getCloudMachineProfile(id);
      setEditingId(machine.id);
      openMachineForm();
      setName(machine.name);
      setProviderId(machine.providerId);
      setWorkspace(machine.workspace);
      setReadRoots((machine.readRoots ?? []).join("\n"));
      setConfigText(JSON.stringify(machine.config, null, 2));
      if (machine.providerId === "boat") {
        updateBoatDraft({
          selectedSandboxId: typeof machine.config.sandbox_id === "string" ? machine.config.sandbox_id : "",
          tailscaleEnabled: machine.config.tailscale_tunnel !== false,
          mode: "existing",
        });
      } else if (machine.providerId === "blaxel") {
        updateBlaxelDraft({
          selectedSandboxName: typeof machine.config.sandbox_name === "string" ? machine.config.sandbox_name : "",
          tailscaleEnabled: machine.config.tailscale_tunnel !== false,
          mode: "existing",
        });
      } else if (machine.providerId === "ssh") {
        setSshFields(parseSshDraftFromConfig(machine.config));
      } else if (machine.providerId === "tailscale") {
        setTailscaleFields(parseTailscaleDraftFromConfig(machine.config));
      }
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Could not load machine profile.");
    }
  }

  const canSubmit = canSubmitMachineForm({
    selectedProvider,
    isBoatSelected,
    isBlaxelSelected,
    isSshSelected,
    isTailscaleSelected,
    boatMode: boatDraft.mode,
    boatConnected: options.boatConnected,
    selectedBoatSandboxId: boatDraft.selectedSandboxId,
    blaxelMode: blaxelDraft.mode,
    newSandboxName: blaxelDraft.newSandboxName,
    selectedSandboxName: blaxelDraft.selectedSandboxName,
    sshHost: sshFields.host,
    tailscalePeerHost: tailscaleFields.host,
    tailscalePeerIp: tailscaleFields.ip,
    name,
    workspace,
  });

  return {
    editingId,
    showMachineForm,
    name,
    setName,
    workspace,
    setWorkspace,
    readRoots,
    setReadRoots,
    configText,
    setConfigText,
    formError,
    setFormError,
    formNotice,
    selectedProvider,
    isBoatSelected,
    isBlaxelSelected,
    isTailscaleSelected,
    isSshSelected,
    selectedBoatSandbox,
    canSubmit,
    creatingSandbox,
    boatDraft,
    updateBoatDraft,
    boatSandboxActionId,
    blaxelDraft,
    updateBlaxelDraft,
    tailscaleFields,
    updateTailscaleFields,
    sshQuickTarget,
    sshFields,
    updateSshFields,
    resetForm,
    openMachineForm,
    syncBoatGuidedConfig,
    syncBlaxelGuidedConfig,
    importSshConfigHost,
    applyProviderSelection,
    handleSshQuickTargetChange,
    handleSelectTailscalePeer,
    handleBoatSandboxLifecycle,
    addMachine,
    startEditingMachine,
  };
}

export type CloudMachineEditorController = ReturnType<typeof useCloudMachineEditor>;
