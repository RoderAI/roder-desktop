import { dialog, ipcMain, type BrowserWindow } from "electron";
import { homedir } from "node:os";
import { savePngDataUrl } from "../../attachment-images";
import { configureImageGenerationKey } from "../../roder-agents/image-credentials";
import type { LocalWorktreeContext } from "../../../src/lib/local-worktrees";
import { isRecord } from "../app-server-events";
import {
  listProjectPickerDirectory,
  ProjectPickerSearchRegistry,
  type ProjectPickerSearchRequest,
} from "../project-picker";
import type { MainServices } from "../services";
import { currentAppearance, openExternalTarget, setMainWindowMinWidth } from "../window";

export type AppIpcDeps = {
  services: MainServices;
  getMainWindow: () => BrowserWindow | null;
  handleRoderRequest: (method: string, params: unknown) => Promise<unknown>;
};

export function registerAppIpcHandlers(deps: AppIpcDeps): void {
  const { services, getMainWindow, handleRoderRequest } = deps;
  let changingImageCredentials = false;
  const projectPickerSearches = new ProjectPickerSearchRegistry(homedir());

  ipcMain.handle("appUpdate:status", () => services.autoUpdate.getStatus());
  ipcMain.handle("appUpdate:check", (_event, interactive?: boolean) =>
    services.autoUpdate.checkForUpdates({ interactive: Boolean(interactive) }),
  );
  ipcMain.handle("appUpdate:install", () => services.autoUpdate.installUpdate());

  ipcMain.handle("roder:status", () => services.roder.status());
  ipcMain.handle("roder:start", async () => {
    const status = await services.roder.start();
    await services.startRoderAgents().catch(services.reportRoderAgentStartupError);
    return status;
  });
  ipcMain.handle("roder:restart", () => services.restartRoderEngine());

  ipcMain.handle("imageGeneration:configure", async (_event, input: unknown) => {
    if (changingImageCredentials) throw Error("Image credential setup is already running.");
    if (!isRecord(input) || typeof input.apiKey !== "string") throw Error("Enter an OpenAI API key.");
    changingImageCredentials = true;
    try {
      return await configureImageGenerationKey(input.apiKey, services.getImageCredentials());
    } finally {
      changingImageCredentials = false;
    }
  });

  ipcMain.handle("roder:appearance", () => currentAppearance());
  ipcMain.handle("openExternal", (_event, url: string) => openExternalTarget(url));
  ipcMain.handle("roder:request", async (_event, method: string, params: unknown) => {
    return handleRoderRequest(method, params);
  });

  ipcMain.handle("worktrees:list", (_event, context: LocalWorktreeContext) =>
    services.getDesktopWorktrees().list(context),
  );
  ipcMain.handle("worktrees:create", (_event, context: LocalWorktreeContext, branch: string) =>
    services.getDesktopWorktrees().create(context, branch),
  );
  ipcMain.handle("worktrees:createForThread", (event, context: LocalWorktreeContext, requestId: number) =>
    services.getDesktopWorktrees().createForThread(context, (step) => {
      if (!event.sender.isDestroyed()) event.sender.send("worktrees:checkoutStep", requestId, step);
    }),
  );
  ipcMain.handle("worktrees:remove", (_event, context: LocalWorktreeContext, path: string) =>
    services.getDesktopWorktrees().remove(context, path),
  );

  ipcMain.handle("window:setMinWidth", (_event, width: number) => {
    setMainWindowMinWidth(getMainWindow(), width);
  });

  ipcMain.handle("workspace:openFolder", async (_event, defaultPath?: string) => {
    const mainWindow = getMainWindow();
    const options: Electron.OpenDialogOptions = {
      title: "Open Folder",
      defaultPath,
      properties: ["openDirectory", "createDirectory"],
    };
    const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });
  ipcMain.handle("workspace:openFolders", async (_event, defaultPath?: string) => {
    const mainWindow = getMainWindow();
    const options: Electron.OpenDialogOptions = {
      title: "Add Workspace Folders",
      defaultPath,
      properties: ["openDirectory", "createDirectory", "multiSelections"],
    };
    const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
    return result.canceled ? null : result.filePaths;
  });

  ipcMain.handle("projectPicker:list", (_event, path: string) => listProjectPickerDirectory(path));
  ipcMain.handle("projectPicker:search", (event, request: ProjectPickerSearchRequest) =>
    projectPickerSearches.search(event.sender.id, request),
  );
  ipcMain.handle("projectPicker:cancelSearch", (event) => projectPickerSearches.cancel(event.sender.id));

  ipcMain.handle("canvas:savePng", (_event, dataUrl: string) =>
    savePngDataUrl(dataUrl, "canvas", "roder-desktop-canvas"),
  );
  ipcMain.handle("clipboard:saveImage", (_event, dataUrl: string) =>
    savePngDataUrl(dataUrl, "clipboard", "roder-desktop-clipboard"),
  );

  ipcMain.handle("appserver:events", () => services.eventLog.getEvents());
  ipcMain.handle("appserver:setEventStreamEnabled", (event, enabled: boolean) => {
    services.eventLog.setStreamEnabled(event.sender, Boolean(enabled));
  });
}
