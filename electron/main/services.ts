import { app, type BrowserWindow } from "electron";
import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { BrowserManager } from "../browser/browser-manager";
import { ChromeBridgeManager } from "../browser/chrome-bridge-manager";
import { ExtensionCatalog } from "../extensions/catalog";
import { ExtensionHost } from "../extensions/extension-host";
import { roderBinaryIdentity } from "../roder/agent-backend-cache";
import { RoderAppServerClient, resolveEmbeddedRoderBinary } from "../roder/app-server-client";
import {
  AgentBackendsManager,
  findExternalBackendRuntime,
  runExternalBackendLogoutCli,
  runtimePathExtraEnv,
} from "../roder/agent-backends";
import { BackendSetupController } from "../roder/backend-setup";
import { TerminalManager } from "../terminal/pty-manager";
import { createThreadHistoryService, type ThreadHistoryPage } from "../threads/thread-history";
import { createThreadHistoryIndexService } from "../threads/thread-history-index";
import type { PlanLimitsService } from "../usage/plan-limits";
import { createPlanLimitsService } from "../usage/plan-limits-setup";
import { defaultUsageLogSources, UsageService } from "../usage/usage-service";
import { DesktopWorktrees } from "../worktrees/desktop-worktrees";
import { GitWorktrees } from "../worktrees/git-worktrees";
import type { Workspace } from "../../src/types/roder";
import { createAgentServices, type AgentServices } from "./agent-services";
import { createAppServerEventLog, type AppServerEventLog } from "./app-server-events";
import { createAutoUpdateController } from "./auto-update";
import { createCloudServices, type CloudServices } from "./cloud-services";
import type { AppCommand } from "./shortcuts";
import type { AppEnvironment } from "./window";
import { openExternalTarget } from "./window";

export type RequestDispatcher = {
  requestEngine: (method: string, params: unknown, enrichRoderAgentContext?: boolean) => Promise<unknown>;
  handleRoderRequest: (method: string, params: unknown) => Promise<unknown>;
};

export type MainServicesDeps = {
  env: AppEnvironment;
  getMainWindow: () => BrowserWindow | null;
  sendToRenderer: (channel: string, payload: unknown) => void;
  sendAppCommand: (command: AppCommand) => void;
  dispatch: RequestDispatcher;
};

export type MainServices = {
  roder: RoderAppServerClient;
  threadHistory: ReturnType<typeof createThreadHistoryService>;
  threadHistoryIndex: ReturnType<typeof createThreadHistoryIndexService>;
  terminal: TerminalManager;
  browser: BrowserManager;
  chromeBridge: ChromeBridgeManager;
  autoUpdate: ReturnType<typeof createAutoUpdateController>;
  cloud: CloudServices;
  eventLog: AppServerEventLog;
  getExtensionCatalog: () => ExtensionCatalog;
  getExtensionHost: () => ExtensionHost;
  getUsageService: () => UsageService;
  getPlanLimitsService: () => PlanLimitsService;
  getDesktopWorktrees: () => DesktopWorktrees;
  getAgentBackends: () => AgentBackendsManager;
  getBackendSetup: () => BackendSetupController;
  restartRoderEngine: () => Promise<ReturnType<RoderAppServerClient["status"]>>;
  stopInteractiveBeforeQuit: () => void;
  shutdownBeforeQuit: () => Promise<void>;
} & Pick<
  AgentServices,
  | "getIssuesService"
  | "getRoderAgentService"
  | "getActiveRoderAgentService"
  | "getImageCredentials"
  | "getSpriteManager"
  | "startRoderAgents"
  | "reportRoderAgentStartupError"
  | "getDesktopAgentTools"
>;

export function createMainServices(deps: MainServicesDeps): MainServices {
  const { env, getMainWindow, sendToRenderer, sendAppCommand, dispatch } = deps;
  const eventLog = createAppServerEventLog(sendToRenderer);

  const cloud = createCloudServices({
    openExternal: openExternalTarget,
    roderRequest: (method, params) => roder.request(method, params),
    sendToRenderer,
  });

  const roder = new RoderAppServerClient({
    getExtraEnv: () => cloud.getRoderExtraEnv(),
  });
  const threadHistory = createThreadHistoryService({
    request: (method, params) => roder.request(method, params) as Promise<ThreadHistoryPage>,
  });
  const threadHistoryIndex = createThreadHistoryIndexService({
    request: (method, params) => roder.request(method, params) as Promise<ThreadHistoryPage>,
  });
  const terminal = new TerminalManager({
    startRemoteTerminal: (options) => cloud.startRemoteTerminal(options),
  });
  const browser = new BrowserManager(env.cdpPort, () => sendAppCommand("newThread"));
  const chromeBridge = new ChromeBridgeManager();
  const autoUpdate = createAutoUpdateController({
    getMainWindow,
    isPackaged: app.isPackaged && !env.packagedDev,
  });

  let extensionCatalog: ExtensionCatalog | null = null;
  let extensionHost: ExtensionHost | null = null;
  let usageService: UsageService | undefined;
  let planLimitsService: PlanLimitsService | undefined;
  let desktopWorktrees: DesktopWorktrees | undefined;
  let agentBackends: AgentBackendsManager | undefined;
  let backendSetup: BackendSetupController | undefined;

  function getDesktopWorktrees(): DesktopWorktrees {
    desktopWorktrees ??= new DesktopWorktrees(
      new GitWorktrees(join(app.getPath("userData"), "worktrees")),
      (method, params) => roder.request(method, params),
    );
    return desktopWorktrees;
  }

  const agents = createAgentServices({
    roderRequest: (method, params) => roder.request(method, params),
    requestEngine: (method, params, enrichRoderAgentContext) =>
      dispatch.requestEngine(method, params, enrichRoderAgentContext),
    handleRoderRequest: (method, params) => dispatch.handleRoderRequest(method, params),
    getDesktopWorktrees,
    sendToRenderer,
    eventLog,
  });

  function getExtensionCatalog(): ExtensionCatalog {
    extensionCatalog ??= new ExtensionCatalog({
      userDataPath: app.getPath("userData"),
      appVersion: app.getVersion(),
    });
    return extensionCatalog;
  }

  function getExtensionHost(): ExtensionHost {
    extensionHost ??= new ExtensionHost({
      userDataPath: app.getPath("userData"),
      appName: env.appName,
      appVersion: app.getVersion(),
      catalog: getExtensionCatalog(),
    });
    return extensionHost;
  }

  /** A workspace's folders, their worktrees, and the resolved form of each, for the usage project filter. */
  async function usageProjectPaths(workspaceId: string): Promise<string[]> {
    const result = (await roder.request("workspace/list", {})) as { workspaces: Workspace[] };
    const roots = result.workspaces.find((entry) => entry.id === workspaceId)?.roots ?? [];
    const worktrees = new GitWorktrees(join(app.getPath("userData"), "worktrees"));
    const paths = new Set<string>();
    for (const root of roots) {
      paths.add(root.path);
      const listed = await worktrees.list(root.path).catch(() => ({ worktrees: [] }));
      for (const worktree of listed.worktrees) paths.add(worktree.path);
    }
    const resolved = await Promise.all(Array.from(paths, (path) => realpath(path).catch(() => null)));
    for (const path of resolved) if (path) paths.add(path);
    return [...paths];
  }

  function getUsageService(): UsageService {
    usageService ??= new UsageService({
      cacheDir: join(app.getPath("userData"), "usage-cache"),
      logSources: defaultUsageLogSources(process.env, homedir()),
      engineRequest: (method, params) => roder.request(method, params),
      resolveProjectPaths: usageProjectPaths,
    });
    return usageService;
  }

  /** Live Claude Code and Codex plan windows for Settings > Usage. See docs/usage.md. */
  function getPlanLimitsService(): PlanLimitsService {
    planLimitsService ??= createPlanLimitsService({
      cacheFile: join(app.getPath("userData"), "usage-cache", "plan-limits.json"),
      env: process.env,
      home: homedir(),
      platform: process.platform,
    });
    return planLimitsService;
  }

  function getBackendSetup(): BackendSetupController {
    backendSetup ??= new BackendSetupController({
      resolveRoderBinary: resolveEmbeddedRoderBinary,
      openExternal: openExternalTarget,
      probeExistingConnection: async (backend) => {
        const status = await getAgentBackends().connectBackend(backend, {
          forceRefresh: true,
          notifyOnChange: true,
          silentFailure: true,
        });
        return { connected: status.connected, modelCount: status.modelCount };
      },
      connectAndActivate: async (backend) => {
        const manager = getAgentBackends();
        await manager.connectBackend(backend, { forceRefresh: true, notifyOnChange: true });
        const snapshot = await manager.selectBackend(backend);
        const status = snapshot.backends[backend];
        return { connected: status.connected, modelCount: status.modelCount };
      },
      onStateChanged: (state) => {
        sendToRenderer("roder:notification", { method: "desktop/backends/setupChanged", params: state });
      },
    });
    return backendSetup;
  }

  function getAgentBackends(): AgentBackendsManager {
    agentBackends ??= new AgentBackendsManager({
      createClient: (backend) =>
        new RoderAppServerClient({
          backend,
          getExtraEnv: () => {
            const runtime = findExternalBackendRuntime(backend);
            return {
              ...cloud.getRoderExtraEnv(),
              ...runtimePathExtraEnv(process.env, runtime),
              ...(backend === "claude-code" && runtime ? { RODER_CLAUDE_CODE_CLI_PATH: runtime } : {}),
            };
          },
        }),
      storagePath: join(app.getPath("userData"), "agent-backends.json"),
      catalogKey: () => {
        try {
          return roderBinaryIdentity(resolveEmbeddedRoderBinary());
        } catch {
          return null;
        }
      },
      runLogoutCommand: (backend) =>
        runExternalBackendLogoutCli(backend, { roderBinaryPath: resolveEmbeddedRoderBinary(), env: process.env }),
      onNotification: (payload) => {
        eventLog.record("notification", payload.method, payload.params);
        sendToRenderer("roder:notification", payload);
      },
      onChanged: (snapshot) => {
        sendToRenderer("roder:notification", { method: "desktop/backends/changed", params: snapshot });
        sendToRenderer("roder:notification", { method: "desktop/providers/changed", params: {} });
      },
      onStderr: (backend, payload) => {
        eventLog.record("stderr", backend, payload);
        sendToRenderer("roder:stderr", payload);
      },
    });
    return agentBackends;
  }

  async function restartRoderEngine(): Promise<ReturnType<RoderAppServerClient["status"]>> {
    await agents.resetForRestart();
    cloud.clearForRestart();
    await agentBackends?.stopAll();
    await cloud.getCloudCredentialsService().hydrate();
    const status = await roder.restart();
    agentBackends?.probeInBackground();
    agents.clearStartPromise();
    await agents.startRoderAgents().catch(agents.reportRoderAgentStartupError);
    return status;
  }

  function stopInteractiveBeforeQuit(): void {
    backendSetup?.stop();
    cloud.stopBoatOAuth();
    terminal.stop();
    cloud.closeRemoteWorkspaces();
    browser.destroy();
  }

  async function shutdownBeforeQuit(): Promise<void> {
    try {
      await agents.stopActiveRoderAgents();
    } finally {
      await Promise.allSettled([
        cloud.stopNetworkBeforeQuit(),
        extensionHost?.stopAll(),
        agentBackends?.stopAll(),
        roder.stop(),
        chromeBridge.stop(),
      ]);
    }
  }

  return {
    roder,
    threadHistory,
    threadHistoryIndex,
    terminal,
    browser,
    chromeBridge,
    autoUpdate,
    cloud,
    eventLog,
    getExtensionCatalog,
    getExtensionHost,
    getIssuesService: agents.getIssuesService,
    getRoderAgentService: agents.getRoderAgentService,
    getActiveRoderAgentService: agents.getActiveRoderAgentService,
    getImageCredentials: agents.getImageCredentials,
    getSpriteManager: agents.getSpriteManager,
    startRoderAgents: agents.startRoderAgents,
    reportRoderAgentStartupError: agents.reportRoderAgentStartupError,
    getDesktopAgentTools: agents.getDesktopAgentTools,
    getUsageService,
    getPlanLimitsService,
    getDesktopWorktrees,
    getAgentBackends,
    getBackendSetup,
    restartRoderEngine,
    stopInteractiveBeforeQuit,
    shutdownBeforeQuit,
  };
}
