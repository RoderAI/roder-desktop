import { app, safeStorage } from "electron";
import { join } from "node:path";
import { BlaxelClient } from "../cloud-machines/blaxel-client";
import { BlaxelTerminalSession } from "../cloud-machines/blaxel-terminal";
import { BoatClient } from "../cloud-machines/boat-client";
import { BoatOAuthController } from "../cloud-machines/boat-oauth";
import { CloudCredentialsService } from "../cloud-machines/credentials";
import { remoteWorkspaceIdForThread, RemoteWorkspaceService } from "../cloud-machines/remote-workspace";
import { CloudMachinesService } from "../cloud-machines/service";
import { TailscaleRunnerGateway } from "../cloud-machines/tailscale-runner-gateway";
import { TailscaleSshClient } from "../cloud-machines/tailscale-ssh";
import { TailscaleSshTerminalSession } from "../cloud-machines/tailscale-terminal";
import { effectiveRunnerProviderId } from "../../src/lib/cloud-machines";
import type { RemoteTerminalHandle } from "../terminal/pty-manager";
import { isRecord } from "./app-server-events";

export type CloudServicesDeps = {
  openExternal: (url: string) => Promise<void>;
  roderRequest: (method: string, params: unknown) => Promise<unknown>;
  sendToRenderer: (channel: string, payload: unknown) => void;
};

export type CloudServices = {
  getCloudMachinesService: () => CloudMachinesService;
  getCloudCredentialsService: () => CloudCredentialsService;
  getBlaxelClient: () => BlaxelClient;
  getBoatClient: () => BoatClient;
  getBoatOAuthController: () => BoatOAuthController;
  getTailscaleSshClient: () => TailscaleSshClient;
  getTailscaleRunnerGateway: () => TailscaleRunnerGateway;
  getRemoteWorkspaceService: () => RemoteWorkspaceService;
  getRoderExtraEnv: () => Record<string, string>;
  startRemoteTerminal: (options: {
    id: string;
    remoteWorkspaceId: string;
    cols: number;
    rows: number;
  }) => Promise<RemoteTerminalHandle>;
  maybeNotifyRemoteFilesChanged: (method: string, params: unknown) => void;
  clearBoatCache: () => void;
  closeRemoteWorkspaces: () => void;
  clearForRestart: () => void;
  stopBoatOAuth: () => void;
  stopNetworkBeforeQuit: () => Promise<void> | undefined;
};

function cloudEncryptionAvailable(): boolean {
  return (
    safeStorage.isEncryptionAvailable() &&
    (process.platform !== "linux" || safeStorage.getSelectedStorageBackend() !== "basic_text")
  );
}

export function createCloudServices(deps: CloudServicesDeps): CloudServices {
  const { openExternal, roderRequest, sendToRenderer } = deps;

  let cloudMachinesService: CloudMachinesService | undefined;
  let cloudCredentialsService: CloudCredentialsService | undefined;
  let blaxelClient: BlaxelClient | undefined;
  let boatClient: BoatClient | undefined;
  let boatOAuthController: BoatOAuthController | undefined;
  let tailscaleSshClient: TailscaleSshClient | undefined;
  let tailscaleRunnerGateway: TailscaleRunnerGateway | undefined;
  let remoteWorkspaceService: RemoteWorkspaceService | undefined;

  function getCloudMachinesService(): CloudMachinesService {
    return (cloudMachinesService ??= new CloudMachinesService({
      filePath: join(app.getPath("userData"), "cloud-machines.enc"),
      encrypt: (value) => safeStorage.encryptString(value),
      decrypt: (value) => safeStorage.decryptString(value),
      encryptionAvailable: cloudEncryptionAvailable,
    }));
  }

  function getCloudCredentialsService(): CloudCredentialsService {
    return (cloudCredentialsService ??= new CloudCredentialsService({
      filePath: join(app.getPath("userData"), "cloud-credentials.enc"),
      encrypt: (value) => safeStorage.encryptString(value),
      decrypt: (value) => safeStorage.decryptString(value),
      encryptionAvailable: cloudEncryptionAvailable,
    }));
  }

  function getBlaxelClient(): BlaxelClient {
    return (blaxelClient ??= new BlaxelClient({
      refreshCliAuth: (auth) => getCloudCredentialsService().refreshBlaxelCliAuth(auth),
    }));
  }

  function getBoatClient(): BoatClient {
    return (boatClient ??= new BoatClient({
      getAccessToken: (options) =>
        getCloudCredentialsService().resolveBoatAccessToken({
          forceRefresh: options?.forceRefresh,
          baseEnv: process.env,
        }),
      sshKeyDir: join(app.getPath("userData"), "boat-ssh"),
    }));
  }

  function getBoatOAuthController(): BoatOAuthController {
    boatOAuthController ??= new BoatOAuthController({
      openExternal,
      onAuthenticated: async ({ tokens, user }) => {
        await getCloudCredentialsService().saveBoatOAuth({
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          expiresAt: tokens.expiresAt,
          scope: tokens.scope,
          userLogin: user.login,
          userDisplayName: user.displayName,
          userEmail: user.email,
        });
        boatClient?.clearCache();
      },
      onStateChanged: (state) => {
        sendToRenderer("roder:notification", { method: "desktop/cloud-machines/boatAuthChanged", params: state });
      },
    });
    return boatOAuthController;
  }

  function getTailscaleSshClient(): TailscaleSshClient {
    return (tailscaleSshClient ??= new TailscaleSshClient());
  }

  function getTailscaleRunnerGateway(): TailscaleRunnerGateway {
    return (tailscaleRunnerGateway ??= new TailscaleRunnerGateway({
      sshClient: getTailscaleSshClient(),
      boatClient: getBoatClient(),
    }));
  }

  function getRemoteWorkspaceService(): RemoteWorkspaceService {
    if (!remoteWorkspaceService) {
      const service = new RemoteWorkspaceService({
        blaxelClient: getBlaxelClient(),
        boatClient: getBoatClient(),
        credentialsService: getCloudCredentialsService(),
        machinesService: getCloudMachinesService(),
        sshClient: getTailscaleSshClient(),
        readThreadRunner: async (threadId) => {
          const result = (await roderRequest("thread/read", { threadId, includeTurns: false })) as {
            thread?: { runner?: unknown };
          };
          const runner = result?.thread?.runner;
          if (!runner || typeof runner !== "object") return null;
          const record = runner as Record<string, unknown>;
          if (typeof record.providerId !== "string" || typeof record.workspace !== "string") return null;
          return {
            providerId: record.providerId,
            workspace: record.workspace,
            config: isRecord(record.config) ? record.config : {},
          };
        },
      });
      service.on("notification", (notification) => {
        sendToRenderer("roder:notification", notification);
      });
      remoteWorkspaceService = service;
    }
    return remoteWorkspaceService;
  }

  function getRoderExtraEnv(): Record<string, string> {
    const cloudEnv = getCloudCredentialsService().getCachedRunnerEnv(process.env);
    const gatewayEnv = tailscaleRunnerGateway?.getRunnerEnv({ ...process.env, ...cloudEnv }) ?? {};
    return { ...cloudEnv, ...gatewayEnv };
  }

  async function startRemoteTerminal({
    id,
    remoteWorkspaceId,
    cols,
    rows,
  }: {
    id: string;
    remoteWorkspaceId: string;
    cols: number;
    rows: number;
  }): Promise<RemoteTerminalHandle> {
    const remoteService = getRemoteWorkspaceService();
    const target = await remoteService.resolveTarget(remoteWorkspaceId);
    const provider = effectiveRunnerProviderId(target);
    if (provider === "tailscale" || provider === "ssh") {
      const peer = await remoteService.resolveSshConnectionTarget(target);
      return new TailscaleSshTerminalSession({
        peer,
        workingDir: target.workspace,
        cols,
        rows,
      });
    }
    if (provider === "boat") {
      const peer = await remoteService.resolveBoatSshConnectionTarget(target);
      return new TailscaleSshTerminalSession({
        peer,
        workingDir: target.workspace,
        cols,
        rows,
      });
    }
    const endpoint = await remoteService.resolveBlaxelEndpoint(target);
    await getBlaxelClient().wakeSandbox(endpoint.auth, endpoint.sandboxUrl);
    const stableSessionId = `roder-${id.replace(/[^a-zA-Z0-9_-]/gu, "_").slice(0, 48)}`;
    return new BlaxelTerminalSession({
      sandboxUrl: endpoint.sandboxUrl,
      auth: endpoint.auth,
      sessionId: stableSessionId,
      workingDir: target.workspace,
      cols,
      rows,
    });
  }

  function maybeNotifyRemoteFilesChanged(method: string, params: unknown): void {
    if (!remoteWorkspaceService || !isRecord(params)) return;
    const threadId = typeof params.threadId === "string" ? params.threadId : "";
    if (!threadId || !remoteWorkspaceService.hasCachedThreadRunner(threadId)) return;
    const shouldRefresh =
      method === "turn/completed" ||
      (method === "item/completed" && isRecord(params.item) && params.item.type === "toolExecution");
    if (!shouldRefresh) return;
    remoteWorkspaceService.invalidateThread(threadId);
    sendToRenderer("roder:notification", {
      method: "workspace/files/statusChanged",
      params: {
        status: {
          workspaceId: remoteWorkspaceIdForThread(threadId),
          state: "ready",
          stale: false,
          roots: [],
          fileCount: 0,
          directoryCount: 0,
        },
      },
    });
  }

  return {
    getCloudMachinesService,
    getCloudCredentialsService,
    getBlaxelClient,
    getBoatClient,
    getBoatOAuthController,
    getTailscaleSshClient,
    getTailscaleRunnerGateway,
    getRemoteWorkspaceService,
    getRoderExtraEnv,
    startRemoteTerminal,
    maybeNotifyRemoteFilesChanged,
    clearBoatCache: () => {
      boatClient?.clearCache();
    },
    closeRemoteWorkspaces: () => {
      remoteWorkspaceService?.closeAll();
    },
    clearForRestart: () => {
      blaxelClient?.clearCache();
      remoteWorkspaceService?.closeAll();
    },
    stopBoatOAuth: () => {
      boatOAuthController?.stop();
    },
    stopNetworkBeforeQuit: () => {
      tailscaleSshClient?.closeAll();
      return tailscaleRunnerGateway?.stop();
    },
  };
}
