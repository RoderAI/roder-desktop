import { app, BrowserWindow, Menu, nativeTheme } from "electron";
import type { McpAuthController } from "./ipc/mcp";
import type { MainServices } from "./services";
import { createApplicationMenuTemplate, type AppCommand } from "./shortcuts";
import { currentAppearance, shouldForceLinuxAccessibility, type AppEnvironment } from "./window";

export type ServiceEventsDeps = {
  services: MainServices;
  sendToRenderer: (channel: string, payload: unknown) => void;
};

export function wireServiceEvents(deps: ServiceEventsDeps): void {
  const { services, sendToRenderer } = deps;

  services.autoUpdate.onStatus((status) => {
    sendToRenderer("appUpdate:status", status);
  });

  services.roder.on("notification", (payload) => {
    services.eventLog.record("notification", payload.method, payload.params);
    sendToRenderer("roder:notification", payload);
    services.cloud.maybeNotifyRemoteFilesChanged(payload.method, payload.params);
    void services
      .getDesktopAgentTools()
      .onNotification(payload.method, payload.params)
      .catch(() => {
        services.eventLog.record("error", "desktop/tools", "Could not resolve a desktop tool execution");
      });
    if (payload.method === "thread/toolExecutionResolved") {
      services.getDesktopAgentTools().onResolved(payload.params);
    }
    const roderAgentService = services.getActiveRoderAgentService();
    if (roderAgentService) {
      void roderAgentService.onNotification(payload.method, payload.params).catch(() => {
        services.eventLog.record("error", "desktop/roders", "Could not process a Roder event");
      });
    }
  });
  services.roder.on("status", (payload) => {
    services.eventLog.record("status", undefined, payload);
    sendToRenderer("roder:status", payload);
  });
  services.roder.on("stderr", (payload) => {
    services.eventLog.record("stderr", undefined, payload);
    sendToRenderer("roder:stderr", payload);
  });

  services.terminal.on("data", (payload) => sendToRenderer("terminal:data", payload));
  services.terminal.on("exit", (payload) => sendToRenderer("terminal:exit", payload));
  services.chromeBridge.on("status", (payload) => sendToRenderer("chromeBridge:status", payload));

  nativeTheme.on("updated", () => {
    sendToRenderer("roder:appearance", currentAppearance());
  });
}

export type AppLifecycleDeps = {
  env: AppEnvironment;
  services: MainServices;
  mcpAuth: McpAuthController;
  getMainWindow: () => BrowserWindow | null;
  createWindow: () => void;
  sendToRenderer: (channel: string, payload: unknown) => void;
  sendAppCommand: (command: AppCommand) => void;
};

export function installAppLifecycle(deps: AppLifecycleDeps): void {
  const { env, services, mcpAuth, getMainWindow, createWindow, sendToRenderer, sendAppCommand } = deps;

  // Do not let a local package take over the installed app's OAuth callback scheme.
  if (!env.packagedDev) {
    app.setAsDefaultProtocolClient("roder");
  }

  // Handle OAuth callback on macOS via open-url event
  app.on("open-url", (_event, url) => {
    mcpAuth.handleOAuthCallback(url);
  });

  // Handle OAuth callback on Windows/Linux via second-instance argv
  app.on("second-instance", (_event, argv) => {
    const deepLink = argv.find((arg) => arg.startsWith("roder://"));
    if (deepLink) {
      mcpAuth.handleOAuthCallback(deepLink);
    }
    const mainWindow = getMainWindow();
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  void app.whenReady().then(async () => {
    if (shouldForceLinuxAccessibility()) {
      app.setAccessibilitySupportEnabled(true);
    }
    Menu.setApplicationMenu(Menu.buildFromTemplate(createApplicationMenuTemplate(sendAppCommand)));
    createWindow();
    mcpAuth.startWatcher();
    // Detect a newer feed version for the sidebar update button (and download on Mac when packaged).
    setTimeout(() => {
      void services.autoUpdate.checkForUpdates({ interactive: false });
    }, 4_000);
    try {
      await Promise.all([
        services.cloud.getCloudCredentialsService().hydrate(),
        services.getAgentBackends().hydrate(),
      ]);
      if (process.platform !== "win32") {
        void services.cloud
          .getTailscaleRunnerGateway()
          .start()
          .catch(() => undefined);
      }
      await services.roder.start();
      const probeTimer = setTimeout(() => {
        services.getAgentBackends().probeInBackground();
      }, 2_500);
      probeTimer.unref?.();
      await services.startRoderAgents().catch(services.reportRoderAgentStartupError);
    } catch (error) {
      sendToRenderer("roder:status", {
        state: "error",
        binary: "unresolved",
        message: (error as Error).message,
      });
    }

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });

  let shuttingDown = false;
  app.on("before-quit", (event) => {
    if (shuttingDown) return;
    event.preventDefault();
    shuttingDown = true;
    services.stopInteractiveBeforeQuit();
    void services
      .shutdownBeforeQuit()
      .finally(() => {
        app.quit();
      })
      .catch(() => app.quit());
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });
}
