import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { AppUpdateStatus } from "../../src/lib/app-update";
import type {
  LocalWorktree,
  LocalWorktreeContext,
  LocalWorktreeList,
  WorktreeCheckoutStep,
} from "../../src/lib/local-worktrees";
import type { MarkdownShellCommand, MarkdownShellResult } from "../../src/lib/markdown-shell-command";
import type { MacComputerUsePermission, MacComputerUsePermissions } from "../../src/lib/macos-computer-use";
import type { Workspace } from "../../src/types/roder";
import type {
  PlanLimits,
  PlanLimitsRequest,
  UsageOverview,
  UsageOverviewRequest,
  UsageSessionsPage,
  UsageSessionsRequest,
} from "../../src/types/usage";
import type { ExtensionCatalogSnapshot } from "../extensions/catalog";
import type { ExtensionTheme } from "../extensions/theme";
import type {
  ProjectPickerListing,
  ProjectPickerSearchRequest,
  ProjectPickerSearchResult,
} from "../main/project-picker";
import type { ClaudeCliStatus } from "../onboarding/claude-cli";
import type { EnvironmentProvider } from "../onboarding/environment";
import type { OnboardingRecord } from "../onboarding/record";
import type { AgentBackendsSnapshot, AntigravityStatus } from "../roder/agent-backends";
import type { BackendSetupState } from "../roder/backend-setup";
import type { AgentBackendId, ExternalAgentBackendId } from "../roder/desktop-backend";

export type RoderNotification = {
  method: string;
  params: unknown;
};

export type RoderStatus = {
  state: "starting" | "ready" | "stopped" | "error";
  binary: string;
  appServerMethods?: string[];
  cwd?: string;
  message?: string;
};

export type SystemAppearance = "dark" | "light";

export type TerminalSnapshot = {
  id: string;
  pid: number;
  remote?: boolean;
};

export type BrowserSnapshot = {
  visible: boolean;
  url: string;
  cdpUrl: string;
  canGoBack: boolean;
  canGoForward: boolean;
  annotating: boolean;
};

export type ChromeBridgeStatus = {
  state: "stopped" | "starting" | "running" | "error";
  url: string | null;
  token: string | null;
  tokenPreview: string | null;
  pairingUrl: string | null;
  pid: number | null;
  clientCount: number;
  lastEvent?: string;
  message?: string;
};

export type BrowserBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type CodexRateWindow = {
  label: string;
  usedPercent: number;
  remainingPercent: number;
  windowMinutes: number | null;
  resetsAt: number | null;
  resetLabel: string;
};

export type CodexAccountSnapshot = {
  signedIn: boolean;
  roderSignedIn: boolean;
  codexSignedIn: boolean;
  displayName: string | null;
  accountId: string | null;
  planType: string | null;
  loginPending: boolean;
  limits: {
    primary: CodexRateWindow | null;
    secondary: CodexRateWindow | null;
    updatedAt: string | null;
  } | null;
  error?: string;
};

export type DroppedFile = {
  name: string;
  path: string;
  type: string;
  size: number;
  imageUrl?: string;
};

export type AppServerEvent = {
  id: number;
  at: string;
  kind: "request" | "response" | "error" | "notification" | "status" | "stderr";
  method?: string;
  payload: unknown;
};

export type AppCommand = {
  command: "newProject" | "newThread" | "openSettings" | "openBrowser" | "openFileSearch" | "checkForUpdates";
};

export type { AppUpdateStatus } from "../../src/lib/app-update";

import { homedir, hostname } from "node:os";

let nextWorktreeRequestId = 0;
let appServerEventSubscribers = 0;

const api = {
  platform: process.platform,
  homeDir: homedir(),
  hostName: hostname(),
  request: (method: string, params?: unknown) => ipcRenderer.invoke("roder:request", method, params ?? {}),
  setMinWindowWidth: (width: number) => ipcRenderer.invoke("window:setMinWidth", width) as Promise<void>,
  start: () => ipcRenderer.invoke("roder:start") as Promise<RoderStatus>,
  restart: () => ipcRenderer.invoke("roder:restart") as Promise<RoderStatus>,
  configureImageGeneration: (params: { apiKey: string }) =>
    ipcRenderer.invoke("imageGeneration:configure", params) as Promise<{ configured: boolean }>,
  status: () => ipcRenderer.invoke("roder:status") as Promise<RoderStatus>,
  appearance: () => ipcRenderer.invoke("roder:appearance") as Promise<SystemAppearance>,
  openExternal: (url: string) => ipcRenderer.invoke("openExternal", url) as Promise<void>,
  listWorktrees: (context: LocalWorktreeContext) =>
    ipcRenderer.invoke("worktrees:list", context) as Promise<LocalWorktreeList>,
  createWorktree: (context: LocalWorktreeContext, branch: string) =>
    ipcRenderer.invoke("worktrees:create", context, branch) as Promise<LocalWorktree>,
  createThreadWorktree: async (context: LocalWorktreeContext, onProgress: (step: WorktreeCheckoutStep) => void) => {
    const requestId = ++nextWorktreeRequestId;
    const listener = (_event: Electron.IpcRendererEvent, id: number, step: WorktreeCheckoutStep) => {
      if (id === requestId) onProgress(step);
    };
    ipcRenderer.on("worktrees:checkoutStep", listener);
    try {
      return (await ipcRenderer.invoke("worktrees:createForThread", context, requestId)) as LocalWorktree;
    } finally {
      ipcRenderer.removeListener("worktrees:checkoutStep", listener);
    }
  },
  removeWorktree: (context: LocalWorktreeContext, path: string) =>
    ipcRenderer.invoke("worktrees:remove", context, path) as Promise<Workspace[]>,
  openWorkspaceFolder: (defaultPath?: string) =>
    ipcRenderer.invoke("workspace:openFolder", defaultPath) as Promise<string | null>,
  openWorkspaceFolders: (defaultPath?: string) =>
    ipcRenderer.invoke("workspace:openFolders", defaultPath) as Promise<string[] | null>,
  projectPickerList: (path: string) => ipcRenderer.invoke("projectPicker:list", path) as Promise<ProjectPickerListing>,
  projectPickerSearch: (request: ProjectPickerSearchRequest) =>
    ipcRenderer.invoke("projectPicker:search", request) as Promise<ProjectPickerSearchResult>,
  projectPickerCancelSearch: () => ipcRenderer.invoke("projectPicker:cancelSearch") as Promise<void>,
  terminalStart: (options?: {
    id?: string;
    cols?: number;
    rows?: number;
    cwd?: string;
    remoteWorkspaceId?: string;
    forceRestart?: boolean;
  }) => ipcRenderer.invoke("terminal:start", options ?? {}) as Promise<TerminalSnapshot>,
  terminalWrite: (data: string, id?: string) => ipcRenderer.invoke("terminal:write", data, id) as Promise<void>,
  runMarkdownShellCommand: (command: MarkdownShellCommand) =>
    ipcRenderer.invoke("terminal:runMarkdownCommand", command) as Promise<MarkdownShellResult>,
  terminalResize: (cols: number, rows: number, id?: string) =>
    ipcRenderer.invoke("terminal:resize", cols, rows, id) as Promise<void>,
  terminalStop: (id?: string) => ipcRenderer.invoke("terminal:stop", id) as Promise<void>,
  browserToggle: (bounds?: BrowserBounds) => ipcRenderer.invoke("browser:toggle", bounds) as Promise<BrowserSnapshot>,
  browserShow: (bounds: BrowserBounds) => ipcRenderer.invoke("browser:show", bounds) as Promise<BrowserSnapshot>,
  browserHide: () => ipcRenderer.invoke("browser:hide") as Promise<BrowserSnapshot>,
  browserNavigate: (url: string) => ipcRenderer.invoke("browser:navigate", url) as Promise<BrowserSnapshot>,
  browserBack: () => ipcRenderer.invoke("browser:back") as Promise<BrowserSnapshot>,
  browserForward: () => ipcRenderer.invoke("browser:forward") as Promise<BrowserSnapshot>,
  browserRefresh: () => ipcRenderer.invoke("browser:refresh") as Promise<BrowserSnapshot>,
  browserCaptureScreenshot: () => ipcRenderer.invoke("browser:captureScreenshot") as Promise<DroppedFile>,
  browserToggleAnnotation: () => ipcRenderer.invoke("browser:toggleAnnotation") as Promise<BrowserSnapshot>,
  browserSetBounds: (bounds: BrowserBounds) =>
    ipcRenderer.invoke("browser:setBounds", bounds) as Promise<BrowserSnapshot>,
  browserSnapshot: () => ipcRenderer.invoke("browser:snapshot") as Promise<BrowserSnapshot>,
  chromeBridgeStatus: () => ipcRenderer.invoke("chromeBridge:status") as Promise<ChromeBridgeStatus>,
  chromeBridgeStart: () => ipcRenderer.invoke("chromeBridge:start") as Promise<ChromeBridgeStatus>,
  chromeBridgeStop: () => ipcRenderer.invoke("chromeBridge:stop") as Promise<ChromeBridgeStatus>,
  chromeBridgeRestart: () => ipcRenderer.invoke("chromeBridge:restart") as Promise<ChromeBridgeStatus>,
  chromeBridgeOpenExtensionOptions: () => ipcRenderer.invoke("chromeBridge:openExtensionOptions") as Promise<void>,
  canvasSavePng: (dataUrl: string) => ipcRenderer.invoke("canvas:savePng", dataUrl) as Promise<DroppedFile>,
  clipboardSaveImage: (dataUrl: string) => ipcRenderer.invoke("clipboard:saveImage", dataUrl) as Promise<DroppedFile>,
  codexAccount: () => ipcRenderer.invoke("codex:account") as Promise<CodexAccountSnapshot>,
  codexLogin: () => ipcRenderer.invoke("codex:login") as Promise<CodexAccountSnapshot>,
  codexLogout: () => ipcRenderer.invoke("codex:logout") as Promise<CodexAccountSnapshot>,
  codexCancelLogin: () => ipcRenderer.invoke("codex:cancelLogin") as Promise<CodexAccountSnapshot>,
  usageOverview: (request: UsageOverviewRequest) =>
    ipcRenderer.invoke("usage:overview", request) as Promise<UsageOverview>,
  usageSessions: (request: UsageSessionsRequest) =>
    ipcRenderer.invoke("usage:sessions", request) as Promise<UsageSessionsPage>,
  usagePlanLimits: (request: PlanLimitsRequest) =>
    ipcRenderer.invoke("usage:plan-limits", request) as Promise<PlanLimits>,
  agentBackendsSnapshot: () => ipcRenderer.invoke("agentBackends:snapshot") as Promise<AgentBackendsSnapshot>,
  agentBackendsSelect: (backend: AgentBackendId) =>
    ipcRenderer.invoke("agentBackends:select", backend) as Promise<AgentBackendsSnapshot>,
  agentBackendsConnect: (backend: ExternalAgentBackendId, options?: { forceRefresh?: boolean }) =>
    ipcRenderer.invoke("agentBackends:connect", backend, options ?? {}) as Promise<AgentBackendsSnapshot>,
  agentBackendsLogout: (backend: ExternalAgentBackendId) =>
    ipcRenderer.invoke("agentBackends:logout", backend) as Promise<AgentBackendsSnapshot>,
  agentBackendsSetupState: () => ipcRenderer.invoke("agentBackends:setupState") as Promise<BackendSetupState>,
  agentBackendsStartSetup: (backend: ExternalAgentBackendId, options?: { forceInstall?: boolean }) =>
    ipcRenderer.invoke("agentBackends:startSetup", backend, options ?? {}) as Promise<BackendSetupState>,
  agentBackendsSubmitSetupCode: (code: string) =>
    ipcRenderer.invoke("agentBackends:submitSetupCode", code) as Promise<BackendSetupState>,
  agentBackendsCancelSetup: () => ipcRenderer.invoke("agentBackends:cancelSetup") as Promise<BackendSetupState>,
  antigravityStatus: () => ipcRenderer.invoke("antigravity:status") as Promise<AntigravityStatus>,
  antigravityConnect: (options?: { forceRefresh?: boolean }) =>
    ipcRenderer.invoke("antigravity:connect", options ?? {}) as Promise<AntigravityStatus>,
  antigravityLogout: () => ipcRenderer.invoke("antigravity:logout") as Promise<AntigravityStatus>,
  claudeCliStatus: () => ipcRenderer.invoke("claude:cliStatus") as Promise<ClaudeCliStatus>,
  onboardingState: () => ipcRenderer.invoke("onboarding:state") as Promise<OnboardingRecord>,
  onboardingComplete: () => ipcRenderer.invoke("onboarding:complete") as Promise<void>,
  onboardingEnvironment: () => ipcRenderer.invoke("onboarding:environment") as Promise<EnvironmentProvider[]>,
  macComputerUsePermissions: () =>
    ipcRenderer.invoke("computerUse:macPermissions") as Promise<MacComputerUsePermissions>,
  openMacComputerUseSettings: (permission: MacComputerUsePermission) =>
    ipcRenderer.invoke("computerUse:openMacSettings", permission) as Promise<void>,
  openMacFullDiskAccessSettings: () => ipcRenderer.invoke("computerUse:openFullDiskAccessSettings") as Promise<void>,
  codexOpenRateLimitHelp: () => ipcRenderer.invoke("codex:openRateLimitHelp") as Promise<void>,
  extensionsList: () => ipcRenderer.invoke("extensions:list") as Promise<ExtensionCatalogSnapshot>,
  extensionsInstallFromFolder: (folderPath: string) =>
    ipcRenderer.invoke("extensions:installFromFolder", folderPath) as Promise<ExtensionCatalogSnapshot>,
  extensionsInstallFromArchive: (archivePath: string) =>
    ipcRenderer.invoke("extensions:installFromArchive", archivePath) as Promise<ExtensionCatalogSnapshot>,
  extensionsSelectAndInstallFolder: () =>
    ipcRenderer.invoke("extensions:selectAndInstallFolder") as Promise<ExtensionCatalogSnapshot>,
  extensionsSelectAndInstallArchive: () =>
    ipcRenderer.invoke("extensions:selectAndInstallArchive") as Promise<ExtensionCatalogSnapshot>,
  extensionsUninstall: (id: string) =>
    ipcRenderer.invoke("extensions:uninstall", id) as Promise<ExtensionCatalogSnapshot>,
  extensionsEnable: (id: string) => ipcRenderer.invoke("extensions:enable", id) as Promise<ExtensionCatalogSnapshot>,
  extensionsDisable: (id: string) => ipcRenderer.invoke("extensions:disable", id) as Promise<ExtensionCatalogSnapshot>,
  extensionsReload: (id: string) => ipcRenderer.invoke("extensions:reload", id) as Promise<ExtensionCatalogSnapshot>,
  extensionsUpdatePreference: (id: string, key: string, value: string | boolean | null) =>
    ipcRenderer.invoke("extensions:updatePreference", id, key, value) as Promise<ExtensionCatalogSnapshot>,
  extensionsReadLogs: (id: string) => ipcRenderer.invoke("extensions:readLogs", id) as Promise<string[]>,
  extensionsActivate: (id: string) =>
    ipcRenderer.invoke("extensions:activate", id) as Promise<ExtensionCatalogSnapshot>,
  extensionsExecuteCommand: (commandId: string, args?: unknown[]) =>
    ipcRenderer.invoke("extensions:executeCommand", commandId, args ?? []) as Promise<unknown>,
  extensionsExecuteTool: (toolId: string, input?: Record<string, unknown>) =>
    ipcRenderer.invoke("extensions:executeTool", toolId, input ?? {}) as Promise<unknown>,
  extensionsReadPanel: (extensionId: string, panelId: string) =>
    ipcRenderer.invoke("extensions:readPanel", extensionId, panelId) as Promise<string>,
  extensionsReadTheme: (extensionId: string, themeId: string) =>
    ipcRenderer.invoke("extensions:readTheme", extensionId, themeId) as Promise<ExtensionTheme>,
  appServerEvents: () => ipcRenderer.invoke("appserver:events") as Promise<AppServerEvent[]>,
  resolveDroppedFiles: (files: File[]) =>
    files.flatMap((file) => {
      const path = webUtils.getPathForFile(file);
      return path ? [{ name: file.name, path, type: file.type, size: file.size } satisfies DroppedFile] : [];
    }),
  onNotification: (callback: (notification: RoderNotification) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, notification: RoderNotification) => callback(notification);
    ipcRenderer.on("roder:notification", listener);
    return () => ipcRenderer.removeListener("roder:notification", listener);
  },
  onStatus: (callback: (status: RoderStatus) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: RoderStatus) => callback(status);
    ipcRenderer.on("roder:status", listener);
    return () => ipcRenderer.removeListener("roder:status", listener);
  },
  onStderr: (callback: (message: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, message: string) => callback(message);
    ipcRenderer.on("roder:stderr", listener);
    return () => ipcRenderer.removeListener("roder:stderr", listener);
  },
  onAppearance: (callback: (appearance: SystemAppearance) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, appearance: SystemAppearance) => callback(appearance);
    ipcRenderer.on("roder:appearance", listener);
    return () => ipcRenderer.removeListener("roder:appearance", listener);
  },
  onAppServerEvent: (callback: (event: AppServerEvent) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, appServerEvent: AppServerEvent) => callback(appServerEvent);
    let active = true;
    ipcRenderer.on("appserver:event", listener);
    appServerEventSubscribers += 1;
    if (appServerEventSubscribers === 1) {
      void ipcRenderer.invoke("appserver:setEventStreamEnabled", true).catch(() => undefined);
    }
    return () => {
      if (!active) {
        return;
      }
      active = false;
      ipcRenderer.removeListener("appserver:event", listener);
      appServerEventSubscribers = Math.max(0, appServerEventSubscribers - 1);
      if (appServerEventSubscribers === 0) {
        void ipcRenderer.invoke("appserver:setEventStreamEnabled", false).catch(() => undefined);
      }
    };
  },
  onAppCommand: (callback: (command: AppCommand) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, command: AppCommand) => callback(command);
    ipcRenderer.on("app:command", listener);
    return () => ipcRenderer.removeListener("app:command", listener);
  },
  onTerminalData: (callback: (payload: { id: string; data: string }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: { id: string; data: string }) => callback(payload);
    ipcRenderer.on("terminal:data", listener);
    return () => ipcRenderer.removeListener("terminal:data", listener);
  },
  onChromeBridgeStatus: (callback: (status: ChromeBridgeStatus) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: ChromeBridgeStatus) => callback(status);
    ipcRenderer.on("chromeBridge:status", listener);
    return () => ipcRenderer.removeListener("chromeBridge:status", listener);
  },
  onTerminalExit: (callback: (payload: { id: string; exitCode: number; signal?: number }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: { id: string; exitCode: number; signal?: number }) =>
      callback(payload);
    ipcRenderer.on("terminal:exit", listener);
    return () => ipcRenderer.removeListener("terminal:exit", listener);
  },
  onMcpAuthRequested: (callback: (request: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, request: unknown) => callback(request);
    ipcRenderer.on("mcp:authRequested", listener);
    return () => ipcRenderer.removeListener("mcp:authRequested", listener);
  },
  onMcpOAuthCallback: (callback: (payload: { id: string; status: "complete" | "failed"; error?: string }) => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: { id: string; status: "complete" | "failed"; error?: string },
    ) => callback(payload);
    ipcRenderer.on("mcp:oauthCallback", listener);
    return () => ipcRenderer.removeListener("mcp:oauthCallback", listener);
  },
  mcpAuthSkip: (id: string) => ipcRenderer.invoke("mcp:authSkip", id) as Promise<void>,
  mcpApiKeySubmit: (id: string, apiKey: string) => ipcRenderer.invoke("mcp:apiKeySubmit", id, apiKey) as Promise<void>,
  mcpOAuthStart: (id: string, url: string) => ipcRenderer.invoke("mcp:oauthStart", id, url) as Promise<void>,
  mcpReadConfig: (configPath: string) =>
    ipcRenderer.invoke("mcp:readConfig", configPath) as Promise<{ config: unknown; error: string | null }>,
  mcpWriteConfig: (configPath: string, config: unknown) =>
    ipcRenderer.invoke("mcp:writeConfig", configPath, config) as Promise<{ error: string | null }>,
  appUpdateStatus: () => ipcRenderer.invoke("appUpdate:status") as Promise<AppUpdateStatus>,
  appUpdateCheck: (interactive = false) =>
    ipcRenderer.invoke("appUpdate:check", interactive) as Promise<AppUpdateStatus>,
  appUpdateInstall: () => ipcRenderer.invoke("appUpdate:install") as Promise<AppUpdateStatus>,
  onAppUpdateStatus: (callback: (status: AppUpdateStatus) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: AppUpdateStatus) => callback(status);
    ipcRenderer.on("appUpdate:status", listener);
    return () => ipcRenderer.removeListener("appUpdate:status", listener);
  },
};

contextBridge.exposeInMainWorld("roderDesktop", api);
