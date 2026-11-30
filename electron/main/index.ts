import type { BrowserWindow } from "electron";
import { createEngineRequester } from "./ipc/engine-request";
import { registerAllIpcHandlers } from "./ipc/index";
import { createMcpAuthController } from "./ipc/mcp";
import { createRoderRequestHandler } from "./ipc/roder-request";
import { installAppLifecycle, wireServiceEvents } from "./lifecycle";
import { createMainServices } from "./services";
import type { AppCommand } from "./shortcuts";
import { configureAppStartup, createMainWindow, resolveAppEnvironment } from "./window";

const env = resolveAppEnvironment(__dirname, MAIN_WINDOW_VITE_DEV_SERVER_URL, MAIN_WINDOW_VITE_NAME);
configureAppStartup(env);

let mainWindow: BrowserWindow | null = null;

function sendToRenderer(channel: string, payload: unknown): void {
  mainWindow?.webContents.send(channel, payload);
}

function sendAppCommand(command: AppCommand): void {
  if (command === "checkForUpdates") {
    void services.autoUpdate.checkForUpdates({ interactive: true });
    return;
  }
  sendToRenderer("app:command", { command });
}

const services = createMainServices({
  env,
  getMainWindow: () => mainWindow,
  sendToRenderer,
  sendAppCommand,
  dispatch: {
    requestEngine: (method, params, enrichRoderAgentContext) => requestEngine(method, params, enrichRoderAgentContext),
    handleRoderRequest: (method, params) => handleRoderRequest(method, params),
  },
});

const requestEngine = createEngineRequester(services);
const handleRoderRequest = createRoderRequestHandler({
  services,
  requestEngine,
  sendAppCommand,
});
const mcpAuth = createMcpAuthController(sendToRenderer);

function createWindow(): void {
  mainWindow = createMainWindow({
    env,
    browser: services.browser,
    sendAppCommand,
    onClosed: () => {
      mainWindow = null;
    },
  });
}

wireServiceEvents({ services, sendToRenderer });

registerAllIpcHandlers({
  services,
  env,
  getMainWindow: () => mainWindow,
  handleRoderRequest,
  mcpAuth,
});

installAppLifecycle({
  env,
  services,
  mcpAuth,
  getMainWindow: () => mainWindow,
  createWindow,
  sendToRenderer,
  sendAppCommand,
});
