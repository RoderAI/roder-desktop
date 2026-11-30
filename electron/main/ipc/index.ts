import type { BrowserWindow } from "electron";
import type { MainServices } from "../services";
import type { AppEnvironment } from "../window";
import { registerAppIpcHandlers } from "./app";
import { registerBackendsAndOnboardingIpcHandlers } from "./backends-onboarding";
import { registerExtensionsIpcHandlers } from "./extensions";
import type { McpAuthController } from "./mcp";
import { registerTerminalAndBrowserIpcHandlers } from "./terminal-browser";

export type AllIpcDeps = {
  services: MainServices;
  env: AppEnvironment;
  getMainWindow: () => BrowserWindow | null;
  handleRoderRequest: (method: string, params: unknown) => Promise<unknown>;
  mcpAuth: McpAuthController;
};

export function registerAllIpcHandlers(deps: AllIpcDeps): void {
  registerAppIpcHandlers({
    services: deps.services,
    getMainWindow: deps.getMainWindow,
    handleRoderRequest: deps.handleRoderRequest,
  });
  registerTerminalAndBrowserIpcHandlers({
    services: deps.services,
    env: deps.env,
    getMainWindow: deps.getMainWindow,
  });
  registerBackendsAndOnboardingIpcHandlers(deps.services);
  registerExtensionsIpcHandlers({
    services: deps.services,
    getMainWindow: deps.getMainWindow,
  });
  deps.mcpAuth.registerIpcHandlers();
}
