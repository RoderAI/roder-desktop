import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type {
  BoatCredentialStatus,
  BoatOAuthState,
  BoatSandboxSummary,
  CloudMachine,
  CloudMachineInput,
  CloudRunnerProvider,
  LocalSshEnvironment,
  LocalTailscaleStatus,
  TailscaleCredentialStatus,
} from "../src/lib/cloud-machines";
import {
  buildBlaxelGuidedConfig,
  buildBoatGuidedConfig,
  buildSshGuidedConfig,
  buildTailscaleGuidedConfig,
  canSubmitMachineForm,
  formatBoatAccountLabel,
  resolveBlaxelSubmission,
  resolveBoatSubmission,
  resolveGenericSubmission,
  resolveSelectedProvider,
  resolveSshSubmission,
  resolveTailscaleSubmission,
} from "../src/components/settings-cloud-machines/machine-config";

const snapshot = vi.hoisted(() => ({
  machines: [] as CloudMachine[],
  providers: [] as CloudRunnerProvider[],
  boatCredentials: null as BoatCredentialStatus | null,
  boatAuthState: null as BoatOAuthState | null,
  boatSandboxes: [] as BoatSandboxSummary[],
  localTailscale: null as LocalTailscaleStatus | null,
  tailscaleCredentials: null as TailscaleCredentialStatus | null,
  localSsh: null as LocalSshEnvironment | null,
  selectedMachineId: "",
  error: "",
  busy: false,
  refresh: vi.fn<() => Promise<void>>(),
  startBoatOAuth: vi.fn<() => Promise<BoatOAuthState>>(),
  save: vi.fn<(input: CloudMachineInput) => Promise<void>>(),
  remove: vi.fn<(id: string) => Promise<void>>(),
  select: vi.fn<(id: string) => void>(),
}));

vi.mock("../src/stores/cloud-machines-store", () => ({
  useCloudMachinesStore: (selector: (state: typeof snapshot) => unknown) => selector(snapshot),
}));

import { SettingsCloudMachinesPanel } from "../src/components/settings-cloud-machines-panel";

beforeEach(() => {
  snapshot.machines = [];
  snapshot.providers = [];
  snapshot.boatCredentials = null;
  snapshot.boatAuthState = null;
  snapshot.boatSandboxes = [];
  snapshot.localTailscale = null;
  snapshot.tailscaleCredentials = null;
  snapshot.localSsh = null;
  snapshot.error = "";
  snapshot.busy = false;
});

describe("cloud machines panel config helpers", () => {
  test("formatBoatAccountLabel prefixes handle with @ unless it is an email", () => {
    expect(
      formatBoatAccountLabel({
        configured: true,
        mode: "oauth",
        source: "oauth",
        preview: null,
        userLogin: "captain",
        userDisplayName: "Captain",
        userEmail: "captain@boat.dev",
        scope: null,
        expiresAt: null,
      }),
    ).toBe("@captain");

    expect(
      formatBoatAccountLabel({
        configured: true,
        mode: "oauth",
        source: "oauth",
        preview: null,
        userLogin: "captain@boat.dev",
        userDisplayName: null,
        userEmail: null,
        scope: null,
        expiresAt: null,
      }),
    ).toBe("captain@boat.dev");
  });

  test("resolveSelectedProvider prioritizes explicit selection, connected boat, blaxel, then non-local", () => {
    const providers: CloudRunnerProvider[] = [
      { provider_id: "unix-local", capabilities: {} },
      { provider_id: "ssh", capabilities: {} },
      { provider_id: "blaxel", capabilities: {} },
      { provider_id: "boat", capabilities: {} },
    ];

    expect(
      resolveSelectedProvider({
        providers,
        providerId: "ssh",
        boatProviderAvailable: true,
        boatConnected: true,
        blaxelProviderAvailable: true,
      })?.provider_id,
    ).toBe("ssh");

    expect(
      resolveSelectedProvider({
        providers,
        providerId: "",
        boatProviderAvailable: true,
        boatConnected: true,
        blaxelProviderAvailable: true,
      })?.provider_id,
    ).toBe("boat");

    expect(
      resolveSelectedProvider({
        providers,
        providerId: "",
        boatProviderAvailable: true,
        boatConnected: false,
        blaxelProviderAvailable: true,
      })?.provider_id,
    ).toBe("blaxel");
  });

  test("guided config builders include optional fields and normalize ports", () => {
    expect(
      buildSshGuidedConfig(
        {
          host: "dev.example.com",
          user: "ubuntu",
          port: "invalid",
          identityFile: "~/.ssh/id_ed25519",
          proxyJump: "",
          tailscaleTunnel: true,
        },
        true,
      ),
    ).toEqual({
      ssh_host: "dev.example.com",
      ssh_user: "ubuntu",
      ssh_port: 22,
      identity_file: "~/.ssh/id_ed25519",
      tailscale_tunnel: true,
    });

    expect(buildTailscaleGuidedConfig({ host: "devbox.ts.net", ip: "100.64.0.1", user: "pz", port: "2222" })).toEqual({
      tailscale_host: "devbox.ts.net",
      tailscale_ip: "100.64.0.1",
      ssh_user: "pz",
      ssh_port: 2222,
    });

    expect(
      buildBoatGuidedConfig({
        sandboxId: "bx_123",
        sandboxName: "alpha",
        workspace: "",
        tailscaleConfigured: true,
        tailscaleTunnel: false,
      }),
    ).toEqual({
      sandbox_id: "bx_123",
      sandbox_name: "alpha",
      working_dir: "/home/user",
      tailscale_tunnel: false,
    });

    expect(
      buildBlaxelGuidedConfig({
        sandboxName: "dev-sbx",
        workspace: "",
        effectiveBlaxelWorkspace: "acme",
        tailscaleConfigured: false,
        tailscaleTunnel: true,
      }),
    ).toEqual({
      sandbox_name: "dev-sbx",
      working_dir: "/workspace",
      cleanup: "keep",
      workspace: "acme",
    });
  });

  test("submission resolvers validate inputs and reject embedded secrets", () => {
    expect(
      resolveBoatSubmission({
        name: "",
        workspace: "",
        sandboxId: "",
        sandboxName: "",
        configText: JSON.stringify({ sandbox_id: "bx_fallback" }),
        tailscaleConfigured: false,
        tailscaleTunnel: true,
      }),
    ).toEqual({
      ok: true,
      name: "bx_fallback",
      workspace: "/home/user",
      config: { sandbox_id: "bx_fallback", working_dir: "/home/user" },
    });

    expect(
      resolveBlaxelSubmission({
        name: "",
        workspace: "/app",
        sandboxName: "my-sbx",
        effectiveBlaxelWorkspace: "team-a",
        configText: JSON.stringify({ api_key: "secret" }),
        tailscaleConfigured: false,
        tailscaleTunnel: true,
      }).ok,
    ).toBe(false);

    expect(
      resolveSshSubmission({
        name: "",
        workspace: "/srv/app",
        ssh: {
          host: "prod.example.com",
          user: "root",
          port: "99999",
          identityFile: "",
          proxyJump: "",
          tailscaleTunnel: false,
        },
        configText: "{}",
        tailscaleConfigured: false,
      }),
    ).toEqual({ ok: false, error: "SSH port must be a number between 1 and 65535." });

    expect(
      resolveTailscaleSubmission({
        name: "",
        workspace: "/home/dev",
        tailscale: { host: "box.ts.net", ip: "100.1.2.3", user: "", port: "22" },
        configText: "{}",
      }),
    ).toEqual({
      ok: true,
      name: "box",
      workspace: "/home/dev",
      config: { tailscale_host: "box.ts.net", tailscale_ip: "100.1.2.3", ssh_port: 22 },
    });

    expect(resolveGenericSubmission({ name: "demo", workspace: "/work", configText: "[]" })).toEqual({
      ok: false,
      error: "Provider configuration must be a JSON object.",
    });
  });

  test("canSubmitMachineForm respects provider-specific requirements", () => {
    const sshProvider: CloudRunnerProvider = { provider_id: "ssh", capabilities: {} };
    expect(
      canSubmitMachineForm({
        selectedProvider: sshProvider,
        isBoatSelected: false,
        isBlaxelSelected: false,
        isSshSelected: true,
        isTailscaleSelected: false,
        boatMode: "existing",
        boatConnected: false,
        selectedBoatSandboxId: "",
        blaxelMode: "existing",
        newSandboxName: "",
        selectedSandboxName: "",
        sshHost: "dev.example.com",
        tailscalePeerHost: "",
        tailscalePeerIp: "",
        name: "",
        workspace: "/srv/app",
      }),
    ).toBe(true);
  });

  test("SettingsCloudMachinesPanel uses semantic status tone classes without raw emerald or dark pairs", () => {
    snapshot.providers = [
      { provider_id: "boat", capabilities: {} },
      { provider_id: "ssh", capabilities: {} },
    ];
    snapshot.boatCredentials = {
      configured: true,
      mode: "oauth",
      source: "oauth",
      preview: "boat…1234",
      userLogin: "captain",
      userDisplayName: "Captain",
      userEmail: null,
      scope: null,
      expiresAt: null,
    };
    snapshot.localSsh = {
      installed: true,
      binaryPath: "/usr/bin/ssh",
      configPath: "/home/user/.ssh/config",
      hosts: [],
      identityFiles: [],
    };

    const html = renderToStaticMarkup(React.createElement(SettingsCloudMachinesPanel));
    expect(html).toContain("bg-tone-success/10");
    expect(html).toContain("text-tone-success-fg");
    expect(html).not.toContain("bg-emerald-");
    expect(html).not.toContain("text-emerald-");
    expect(html).not.toContain("dark:text-");
  });
});
