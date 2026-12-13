import { ipcMain, shell, systemPreferences } from "electron";
import { homedir } from "node:os";
import {
  cancelCodexLogin,
  getCodexAccountSnapshot,
  logoutCodex,
  openRateLimitHelp,
  startCodexLogin,
} from "../../codex/codex-account";
import { findClaudeCli } from "../../onboarding/claude-cli";
import { detectEnvironmentProviders } from "../../onboarding/environment";
import {
  openMacComputerUseSettings,
  openMacFullDiskAccessSettings,
  readMacComputerUsePermissions,
} from "../../onboarding/macos-computer-use";
import { onboardingRecordPath, readOnboardingRecord, writeOnboardingRecord } from "../../onboarding/record";
import type { AgentBackendId, ExternalAgentBackendId } from "../../roder/desktop-backend";
import type { PlanLimitsRequest, UsageOverviewRequest, UsageSessionsRequest } from "../../../src/types/usage";
import type { MainServices } from "../services";

export function registerBackendsAndOnboardingIpcHandlers(services: MainServices): void {
  ipcMain.handle("codex:account", () => getCodexAccountSnapshot());
  ipcMain.handle("codex:login", () => startCodexLogin());
  ipcMain.handle("codex:logout", () => logoutCodex());
  ipcMain.handle("codex:cancelLogin", () => cancelCodexLogin());
  ipcMain.handle("codex:openRateLimitHelp", () => openRateLimitHelp());

  ipcMain.handle("usage:overview", (_event, request: UsageOverviewRequest) =>
    services.getUsageService().overview(request ?? {}),
  );
  ipcMain.handle("usage:sessions", (_event, request: UsageSessionsRequest) =>
    services.getUsageService().sessions(request ?? {}),
  );
  ipcMain.handle("usage:plan-limits", (_event, request: PlanLimitsRequest) =>
    services.getPlanLimitsService().limits({ refresh: request?.refresh === true }),
  );

  ipcMain.handle("agentBackends:snapshot", async () => {
    const manager = services.getAgentBackends();
    await manager.hydrate();
    return manager.getSnapshot();
  });
  ipcMain.handle("agentBackends:select", (_event, backend: AgentBackendId) =>
    services.getAgentBackends().selectBackend(backend),
  );
  ipcMain.handle(
    "agentBackends:connect",
    async (_event, backend: ExternalAgentBackendId, options?: { forceRefresh?: boolean }) => {
      const manager = services.getAgentBackends();
      await manager.connectBackend(backend, { forceRefresh: Boolean(options?.forceRefresh), notifyOnChange: true });
      return manager.getSnapshot();
    },
  );
  ipcMain.handle("agentBackends:logout", (_event, backend: ExternalAgentBackendId) =>
    services.getAgentBackends().logoutBackend(backend),
  );
  ipcMain.handle("agentBackends:setupState", () => services.getBackendSetup().getState());
  ipcMain.handle(
    "agentBackends:startSetup",
    (_event, backend: ExternalAgentBackendId, options?: { forceInstall?: boolean }) =>
      services.getBackendSetup().start(backend, options ?? {}),
  );
  ipcMain.handle("agentBackends:submitSetupCode", (_event, code: string) =>
    services.getBackendSetup().submitCode(code),
  );
  ipcMain.handle("agentBackends:cancelSetup", () => services.getBackendSetup().cancel());

  ipcMain.handle("antigravity:status", async () => {
    const manager = services.getAgentBackends();
    await manager.hydrate();
    return manager.getAntigravityStatus();
  });
  ipcMain.handle("antigravity:connect", async (_event, options?: { forceRefresh?: boolean }) => {
    const manager = services.getAgentBackends();
    await manager.connectBackend("antigravity", { forceRefresh: Boolean(options?.forceRefresh), notifyOnChange: true });
    return manager.getAntigravityStatus();
  });
  ipcMain.handle("antigravity:logout", async () => {
    const manager = services.getAgentBackends();
    await manager.logoutBackend("antigravity");
    return manager.getAntigravityStatus();
  });

  ipcMain.handle("claude:cliStatus", () =>
    findClaudeCli({ env: process.env, platform: process.platform, homeDir: homedir() }),
  );
  ipcMain.handle("onboarding:state", () => readOnboardingRecord(onboardingRecordPath(process.env, homedir())));
  ipcMain.handle("onboarding:complete", () =>
    writeOnboardingRecord(onboardingRecordPath(process.env, homedir()), new Date().toISOString()),
  );
  ipcMain.handle("onboarding:environment", () => detectEnvironmentProviders(process.env));

  ipcMain.handle("computerUse:macPermissions", () =>
    readMacComputerUsePermissions(process.platform, systemPreferences),
  );
  ipcMain.handle("computerUse:openMacSettings", (_event, permission: unknown) =>
    openMacComputerUseSettings(process.platform, permission, (url) => shell.openExternal(url)),
  );
  ipcMain.handle("computerUse:openFullDiskAccessSettings", () =>
    openMacFullDiskAccessSettings(process.platform, process.getSystemVersion(), (url) => shell.openExternal(url)),
  );
}
