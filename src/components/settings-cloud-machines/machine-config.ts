import {
  validateMachineConfig,
  type BoatCredentialStatus,
  type BoatSandboxSize,
  type CloudRunnerProvider,
} from "@/lib/cloud-machines";

export const fieldClass =
  "min-h-8 w-full rounded-lg border border-input bg-background px-3 py-1.5 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

export type FeedbackMessage = {
  kind: "info" | "error";
  text: string;
};

export type SshGuidedValues = {
  host: string;
  user: string;
  port: string;
  identityFile: string;
  proxyJump: string;
  tailscaleTunnel: boolean;
};

export type TailscaleGuidedValues = {
  host: string;
  ip: string;
  user: string;
  port: string;
};

export type BoatDraft = {
  mode: "existing" | "create";
  selectedSandboxId: string;
  tailscaleEnabled: boolean;
  newSandboxName: string;
  newSandboxSize: BoatSandboxSize;
  newSandboxEnvironment: string;
};

export type BlaxelDraft = {
  mode: "existing" | "create";
  selectedSandboxName: string;
  tailscaleEnabled: boolean;
  newSandboxName: string;
  newSandboxImage: string;
  newSandboxMemory: string;
};

export const DEFAULT_BOAT_DRAFT: BoatDraft = {
  mode: "existing",
  selectedSandboxId: "",
  tailscaleEnabled: true,
  newSandboxName: "",
  newSandboxSize: "default",
  newSandboxEnvironment: "",
};

export const DEFAULT_BLAXEL_DRAFT: BlaxelDraft = {
  mode: "existing",
  selectedSandboxName: "",
  tailscaleEnabled: true,
  newSandboxName: "",
  newSandboxImage: "blaxel/py-app:latest",
  newSandboxMemory: "4096",
};

export const DEFAULT_SSH_VALUES: SshGuidedValues = {
  host: "",
  user: "",
  port: "22",
  identityFile: "",
  proxyJump: "",
  tailscaleTunnel: false,
};

export const DEFAULT_TAILSCALE_VALUES: TailscaleGuidedValues = {
  host: "",
  ip: "",
  user: "",
  port: "22",
};

export function formatBoatAccountLabel(boatCredentials: BoatCredentialStatus | null): string | null {
  if (boatCredentials?.userLogin) {
    return boatCredentials.userLogin.includes("@") ? boatCredentials.userLogin : `@${boatCredentials.userLogin}`;
  }
  return boatCredentials?.userDisplayName || boatCredentials?.userEmail || null;
}

export function resolveSelectedProvider(params: {
  providers: CloudRunnerProvider[];
  providerId: string;
  boatProviderAvailable: boolean;
  boatConnected: boolean;
  blaxelProviderAvailable: boolean;
}): CloudRunnerProvider | undefined {
  const { providers, providerId, boatProviderAvailable, boatConnected, blaxelProviderAvailable } = params;
  return (
    providers.find((provider) => provider.provider_id === providerId) ??
    (boatProviderAvailable && boatConnected
      ? providers.find((provider) => provider.provider_id === "boat")
      : undefined) ??
    (blaxelProviderAvailable ? providers.find((provider) => provider.provider_id === "blaxel") : undefined) ??
    (boatProviderAvailable ? providers.find((provider) => provider.provider_id === "boat") : undefined) ??
    providers.find((provider) => provider.provider_id !== "unix-local") ??
    providers[0]
  );
}

export function parsePortOrDefault(rawPort: string): number {
  const parsedPort = Number.parseInt(rawPort.trim(), 10);
  return Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535 ? parsedPort : 22;
}

export function isValidOptionalPort(rawPort: string): boolean {
  const trimmed = rawPort.trim();
  if (!trimmed) return true;
  const parsedPort = Number.parseInt(trimmed, 10);
  return Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535;
}

export function buildSshGuidedConfig(values: SshGuidedValues, tailscaleConfigured: boolean): Record<string, unknown> {
  const cleanHost = values.host.trim();
  const cleanUser = values.user.trim();
  const cleanKey = values.identityFile.trim();
  const cleanJump = values.proxyJump.trim();
  return {
    ...(cleanHost ? { ssh_host: cleanHost } : {}),
    ...(cleanUser ? { ssh_user: cleanUser } : {}),
    ssh_port: parsePortOrDefault(values.port),
    ...(cleanKey ? { identity_file: cleanKey } : {}),
    ...(cleanJump ? { proxy_jump: cleanJump } : {}),
    ...(tailscaleConfigured ? { tailscale_tunnel: values.tailscaleTunnel } : {}),
  };
}

export function buildTailscaleGuidedConfig(values: TailscaleGuidedValues): Record<string, unknown> {
  const cleanHost = values.host.trim();
  const cleanIp = values.ip.trim();
  const cleanUser = values.user.trim();
  return {
    ...(cleanHost ? { tailscale_host: cleanHost } : {}),
    ...(cleanIp ? { tailscale_ip: cleanIp } : {}),
    ...(cleanUser ? { ssh_user: cleanUser } : {}),
    ssh_port: parsePortOrDefault(values.port),
  };
}

export function buildBoatGuidedConfig(params: {
  sandboxId: string;
  sandboxName: string;
  workspace: string;
  tailscaleConfigured: boolean;
  tailscaleTunnel: boolean;
}): Record<string, unknown> {
  const cleanId = params.sandboxId.trim();
  const cleanName = params.sandboxName.trim();
  const cleanWorkspace = params.workspace.trim() || "/home/user";
  return {
    ...(cleanId ? { sandbox_id: cleanId } : {}),
    ...(cleanName ? { sandbox_name: cleanName } : {}),
    working_dir: cleanWorkspace,
    ...(params.tailscaleConfigured ? { tailscale_tunnel: params.tailscaleTunnel } : {}),
  };
}

export function buildBlaxelGuidedConfig(params: {
  sandboxName: string;
  workspace: string;
  effectiveBlaxelWorkspace: string;
  tailscaleConfigured: boolean;
  tailscaleTunnel: boolean;
}): Record<string, unknown> {
  const cleanWorkspace = params.workspace.trim() || "/workspace";
  const config: Record<string, unknown> = {
    sandbox_name: params.sandboxName,
    working_dir: cleanWorkspace,
    cleanup: "keep",
    ...(params.tailscaleConfigured ? { tailscale_tunnel: params.tailscaleTunnel } : {}),
  };
  if (params.effectiveBlaxelWorkspace) {
    config.workspace = params.effectiveBlaxelWorkspace;
  }
  return config;
}

export function extractConfigStringField(configText: string, key: string): string {
  try {
    const parsed: unknown = JSON.parse(configText);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const candidate = (parsed as Record<string, unknown>)[key];
      if (typeof candidate === "string" && candidate.trim()) {
        return candidate.trim();
      }
    }
  } catch {
    // Caller validates invalid JSON separately.
  }
  return "";
}

function parseBaseConfigObject(configText: string): Record<string, unknown> {
  const parsed: unknown = configText.trim() ? JSON.parse(configText) : {};
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
}

export type MachineSubmissionResult =
  | { ok: true; name: string; workspace: string; config: Record<string, unknown> }
  | { ok: false; error: string };

export function resolveBoatSubmission(params: {
  name: string;
  workspace: string;
  sandboxId: string;
  sandboxName: string;
  configText: string;
  tailscaleConfigured: boolean;
  tailscaleTunnel: boolean;
}): MachineSubmissionResult {
  const resolvedWorkspace = params.workspace.trim() || "/home/user";
  const sandboxId = params.sandboxId.trim() || extractConfigStringField(params.configText, "sandbox_id");
  if (!sandboxId) {
    return {
      ok: false,
      error: "Choose an existing Boat sandbox, enter a Boat sandbox ID (bx_...), or create a new one.",
    };
  }
  const sandboxName = params.sandboxName.trim();
  const resolvedName = params.name.trim() || sandboxName || sandboxId;
  try {
    const baseConfig = parseBaseConfigObject(params.configText);
    const config = validateMachineConfig({
      ...baseConfig,
      sandbox_id: sandboxId,
      ...(sandboxName ? { sandbox_name: sandboxName } : {}),
      working_dir: resolvedWorkspace,
      ...(params.tailscaleConfigured ? { tailscale_tunnel: params.tailscaleTunnel } : {}),
    });
    return { ok: true, name: resolvedName, workspace: resolvedWorkspace, config };
  } catch {
    return {
      ok: false,
      error:
        "Enter a valid JSON object without credentials. Sign in with Boat in Connections instead of placing tokens in config.",
    };
  }
}

export function resolveBlaxelSubmission(params: {
  name: string;
  workspace: string;
  sandboxName: string;
  effectiveBlaxelWorkspace: string;
  configText: string;
  tailscaleConfigured: boolean;
  tailscaleTunnel: boolean;
}): MachineSubmissionResult {
  const resolvedWorkspace = params.workspace.trim() || "/workspace";
  const sandboxName = params.sandboxName.trim() || extractConfigStringField(params.configText, "sandbox_name");
  if (!sandboxName) {
    return { ok: false, error: "Choose an existing Blaxel sandbox or create a new one." };
  }
  const resolvedName = params.name.trim() || sandboxName;
  try {
    const baseConfig = parseBaseConfigObject(params.configText);
    const config = validateMachineConfig({
      ...baseConfig,
      sandbox_name: sandboxName,
      working_dir: resolvedWorkspace,
      ...(params.effectiveBlaxelWorkspace && !baseConfig.workspace
        ? { workspace: params.effectiveBlaxelWorkspace }
        : {}),
      cleanup: typeof baseConfig.cleanup === "string" ? baseConfig.cleanup : "keep",
      ...(params.tailscaleConfigured ? { tailscale_tunnel: params.tailscaleTunnel } : {}),
    });
    return { ok: true, name: resolvedName, workspace: resolvedWorkspace, config };
  } catch {
    return {
      ok: false,
      error: "Enter a valid JSON object without credentials. Supply secrets through the app-server environment.",
    };
  }
}

export function resolveSshSubmission(params: {
  name: string;
  workspace: string;
  ssh: SshGuidedValues;
  configText: string;
  tailscaleConfigured: boolean;
}): MachineSubmissionResult {
  const host = params.ssh.host.trim();
  if (!host) {
    return { ok: false, error: "Enter an SSH hostname, IP address, or ~/.ssh/config alias." };
  }
  const resolvedWorkspace = params.workspace.trim();
  if (!resolvedWorkspace) {
    return { ok: false, error: "Enter the remote workspace path on that SSH server (e.g. /home/ubuntu/project)." };
  }
  const resolvedName = params.name.trim() || host.split(".")[0] || host;
  if (!isValidOptionalPort(params.ssh.port)) {
    return { ok: false, error: "SSH port must be a number between 1 and 65535." };
  }
  try {
    const baseConfig = parseBaseConfigObject(params.configText);
    const config = validateMachineConfig({
      ...baseConfig,
      ssh_host: host,
      ...(params.ssh.user.trim() ? { ssh_user: params.ssh.user.trim() } : {}),
      ssh_port: parsePortOrDefault(params.ssh.port),
      ...(params.ssh.identityFile.trim() ? { identity_file: params.ssh.identityFile.trim() } : {}),
      ...(params.ssh.proxyJump.trim() ? { proxy_jump: params.ssh.proxyJump.trim() } : {}),
      ...(params.tailscaleConfigured ? { tailscale_tunnel: params.ssh.tailscaleTunnel } : {}),
    });
    return { ok: true, name: resolvedName, workspace: resolvedWorkspace, config };
  } catch {
    return {
      ok: false,
      error: "Enter a valid JSON object without credentials. Keep private keys on disk and reference their path only.",
    };
  }
}

export function resolveTailscaleSubmission(params: {
  name: string;
  workspace: string;
  tailscale: TailscaleGuidedValues;
  configText: string;
}): MachineSubmissionResult {
  const host = params.tailscale.host.trim();
  const ip = params.tailscale.ip.trim();
  if (!host && !ip) {
    return { ok: false, error: "Select a Tailscale peer or enter a Tailscale hostname / 100.x IP address." };
  }
  const resolvedWorkspace = params.workspace.trim();
  if (!resolvedWorkspace) {
    return { ok: false, error: "Enter the remote workspace path on that Tailscale machine (e.g. /home/user/project)." };
  }
  const resolvedName = params.name.trim() || host.split(".")[0] || ip;
  if (!isValidOptionalPort(params.tailscale.port)) {
    return { ok: false, error: "SSH port must be a number between 1 and 65535." };
  }
  try {
    const baseConfig = parseBaseConfigObject(params.configText);
    const config = validateMachineConfig({
      ...baseConfig,
      ...(host ? { tailscale_host: host } : {}),
      ...(ip ? { tailscale_ip: ip } : {}),
      ...(params.tailscale.user.trim() ? { ssh_user: params.tailscale.user.trim() } : {}),
      ssh_port: parsePortOrDefault(params.tailscale.port),
    });
    return { ok: true, name: resolvedName, workspace: resolvedWorkspace, config };
  } catch {
    return {
      ok: false,
      error: "Enter a valid JSON object without credentials. Supply secrets through the app-server environment.",
    };
  }
}

export function resolveGenericSubmission(params: {
  name: string;
  workspace: string;
  configText: string;
}): MachineSubmissionResult {
  let config: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(params.configText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, error: "Provider configuration must be a JSON object." };
    }
    config = parsed as Record<string, unknown>;
    validateMachineConfig(config);
  } catch {
    return {
      ok: false,
      error: "Enter a valid JSON object without credentials. Supply secrets through the app-server environment.",
    };
  }
  const resolvedName = params.name.trim();
  const resolvedWorkspace = params.workspace.trim();
  if (!resolvedName || !resolvedWorkspace) {
    return { ok: false, error: "Enter a name, select a provider, and enter the remote workspace path." };
  }
  return { ok: true, name: resolvedName, workspace: resolvedWorkspace, config };
}

export function parseSshDraftFromConfig(config: Record<string, unknown>): SshGuidedValues {
  return {
    host: typeof config.ssh_host === "string" ? config.ssh_host : "",
    user: typeof config.ssh_user === "string" ? config.ssh_user : "",
    port: typeof config.ssh_port === "number" ? String(config.ssh_port) : "22",
    identityFile: typeof config.identity_file === "string" ? config.identity_file : "",
    proxyJump: typeof config.proxy_jump === "string" ? config.proxy_jump : "",
    tailscaleTunnel: config.tailscale_tunnel === true,
  };
}

export function parseTailscaleDraftFromConfig(config: Record<string, unknown>): TailscaleGuidedValues {
  return {
    host: typeof config.tailscale_host === "string" ? config.tailscale_host : "",
    ip: typeof config.tailscale_ip === "string" ? config.tailscale_ip : "",
    user: typeof config.ssh_user === "string" ? config.ssh_user : "",
    port: typeof config.ssh_port === "number" ? String(config.ssh_port) : "22",
  };
}

export function canSubmitMachineForm(params: {
  selectedProvider: CloudRunnerProvider | undefined;
  isBoatSelected: boolean;
  isBlaxelSelected: boolean;
  isSshSelected: boolean;
  isTailscaleSelected: boolean;
  boatMode: "existing" | "create";
  boatConnected: boolean;
  selectedBoatSandboxId: string;
  blaxelMode: "existing" | "create";
  newSandboxName: string;
  selectedSandboxName: string;
  sshHost: string;
  tailscalePeerHost: string;
  tailscalePeerIp: string;
  name: string;
  workspace: string;
}): boolean {
  const {
    selectedProvider,
    isBoatSelected,
    isBlaxelSelected,
    isSshSelected,
    isTailscaleSelected,
    boatMode,
    boatConnected,
    selectedBoatSandboxId,
    blaxelMode,
    newSandboxName,
    selectedSandboxName,
    sshHost,
    tailscalePeerHost,
    tailscalePeerIp,
    name,
    workspace,
  } = params;

  if (isBoatSelected) {
    return Boolean(selectedProvider && (boatMode === "create" ? boatConnected : selectedBoatSandboxId.trim()));
  }
  if (isBlaxelSelected) {
    return Boolean(
      selectedProvider && (blaxelMode === "create" ? newSandboxName.trim() : selectedSandboxName.trim() || name.trim()),
    );
  }
  if (isSshSelected) {
    return Boolean(selectedProvider && sshHost.trim() && workspace.trim());
  }
  if (isTailscaleSelected) {
    return Boolean(selectedProvider && (tailscalePeerHost.trim() || tailscalePeerIp.trim()) && workspace.trim());
  }
  return Boolean(name.trim() && workspace.trim() && selectedProvider);
}
