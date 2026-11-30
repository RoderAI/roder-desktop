import { dialog, ipcMain, type BrowserWindow } from "electron";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { JsonObject } from "@roderai/extension-api";
import { readExtensionTheme } from "../../extensions/theme";
import type { MainServices } from "../services";

export type ExtensionsIpcDeps = {
  services: MainServices;
  getMainWindow: () => BrowserWindow | null;
};

export function registerExtensionsIpcHandlers(deps: ExtensionsIpcDeps): void {
  const { services, getMainWindow } = deps;

  ipcMain.handle("extensions:list", () => services.getExtensionCatalog().list());
  ipcMain.handle("extensions:installFromFolder", async (_event, folderPath: string) => {
    await services.getExtensionCatalog().installFromFolder(folderPath);
    return services.getExtensionCatalog().list();
  });
  ipcMain.handle("extensions:installFromArchive", async (_event, archivePath: string) => {
    await services.getExtensionCatalog().installFromArchive(archivePath);
    return services.getExtensionCatalog().list();
  });
  ipcMain.handle("extensions:selectAndInstallFolder", async () => {
    const mainWindow = getMainWindow();
    const options: Electron.OpenDialogOptions = {
      title: "Install Extension From Folder",
      properties: ["openDirectory"],
    };
    const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
    if (result.canceled || !result.filePaths[0]) {
      return services.getExtensionCatalog().list();
    }
    await services.getExtensionCatalog().installFromFolder(result.filePaths[0]);
    return services.getExtensionCatalog().list();
  });
  ipcMain.handle("extensions:selectAndInstallArchive", async () => {
    const mainWindow = getMainWindow();
    const options: Electron.OpenDialogOptions = {
      title: "Install Extension Package",
      filters: [{ name: "Roder Extension Packages", extensions: ["rdx"] }],
      properties: ["openFile"],
    };
    const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
    if (result.canceled || !result.filePaths[0]) {
      return services.getExtensionCatalog().list();
    }
    await services.getExtensionCatalog().installFromArchive(result.filePaths[0]);
    return services.getExtensionCatalog().list();
  });
  ipcMain.handle("extensions:uninstall", async (_event, id: string) => {
    await services.getExtensionHost().deactivateExtension(id);
    return services.getExtensionCatalog().uninstall(id);
  });
  ipcMain.handle("extensions:enable", async (_event, id: string) => {
    await services.getExtensionCatalog().enable(id);
    return services.getExtensionCatalog().list();
  });
  ipcMain.handle("extensions:disable", async (_event, id: string) => {
    await services.getExtensionHost().deactivateExtension(id);
    await services.getExtensionCatalog().disable(id);
    return services.getExtensionCatalog().list();
  });
  ipcMain.handle("extensions:reload", async (_event, id: string) => {
    await services.getExtensionHost().reloadExtension(id);
    return services.getExtensionCatalog().list();
  });
  ipcMain.handle(
    "extensions:updatePreference",
    async (_event, id: string, key: string, value: string | boolean | null) => {
      await services.getExtensionCatalog().updatePreference(id, key, value);
      return services.getExtensionCatalog().list();
    },
  );
  ipcMain.handle("extensions:readLogs", (_event, id: string) => services.getExtensionCatalog().readLogs(id));
  ipcMain.handle("extensions:activate", async (_event, id: string) => {
    await services.getExtensionHost().activateExtension(id);
    return services.getExtensionCatalog().list();
  });
  ipcMain.handle("extensions:executeCommand", (_event, commandId: string, args?: unknown[]) =>
    services.getExtensionHost().executeCommand(commandId, args ?? []),
  );
  ipcMain.handle("extensions:executeTool", (_event, toolId: string, input?: Record<string, unknown>) =>
    services.getExtensionHost().executeTool(toolId, (input ?? {}) as JsonObject),
  );
  ipcMain.handle("extensions:readPanel", async (_event, extensionId: string, panelId: string) => {
    const extension = await services.getExtensionCatalog().get(extensionId);
    const panel = extension?.manifest.contributes.views.panels.find((candidate) => candidate.id === panelId);
    if (!extension || !panel || !panel.html) {
      throw new Error(`Extension panel ${panelId} is not available`);
    }
    const panelPath = resolve(extension.source.path, panel.html);
    const extensionRoot = resolve(extension.source.path);
    if (!panelPath.startsWith(`${extensionRoot}/`) && panelPath !== extensionRoot) {
      throw new Error(`Extension panel ${panelId} points outside the extension package`);
    }
    return readFile(panelPath, "utf8");
  });
  ipcMain.handle("extensions:readTheme", async (_event, extensionId: string, themeId: string) => {
    const extension = await services.getExtensionCatalog().get(extensionId);
    if (!extension || !extension.enabled) {
      throw new Error(`Extension ${extensionId} is not installed or enabled`);
    }
    return readExtensionTheme(extension, themeId);
  });
}
