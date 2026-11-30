import { ipcMain, type BrowserWindow, type Rectangle } from "electron";
import { runMarkdownShellCommand } from "../../terminal/markdown-shell-command";
import type { TerminalStartOptions } from "../../terminal/pty-manager";
import { scaleRendererBounds } from "../renderer-scale";
import type { MainServices } from "../services";
import { rendererEntryUrl, type AppEnvironment } from "../window";

export type TerminalBrowserIpcDeps = {
  services: MainServices;
  env: AppEnvironment;
  getMainWindow: () => BrowserWindow | null;
};

export function registerTerminalAndBrowserIpcHandlers(deps: TerminalBrowserIpcDeps): void {
  const { services, env, getMainWindow } = deps;

  ipcMain.handle("terminal:start", (_event, options: TerminalStartOptions) =>
    services.terminal.start({ ...options, cwd: options?.cwd || process.cwd() }),
  );
  ipcMain.handle("terminal:write", (_event, data: string, id?: string) => services.terminal.write(data, id));
  ipcMain.handle("terminal:runMarkdownCommand", (event, command: unknown) => {
    const contents = getMainWindow()?.webContents;
    const frame = event.senderFrame;
    if (!contents || event.sender !== contents || !frame || frame.parent) {
      throw new Error("Only the desktop window can run a Markdown command.");
    }
    const actual = new URL(frame.url);
    const renderer = rendererEntryUrl(env);
    actual.hash = renderer.hash = "";
    actual.search = renderer.search = "";
    if (actual.href !== renderer.href) {
      throw new Error("Only the desktop window can run a Markdown command.");
    }
    return runMarkdownShellCommand(command);
  });
  ipcMain.handle("terminal:resize", (_event, cols: number, rows: number, id?: string) =>
    services.terminal.resize(cols, rows, id),
  );
  ipcMain.handle("terminal:stop", (_event, id?: string) => services.terminal.stop(id));

  ipcMain.handle("browser:toggle", (_event, bounds?: Rectangle) =>
    services.browser.toggle(scaleRendererBounds(bounds)),
  );
  ipcMain.handle("browser:show", (_event, bounds: Rectangle) => services.browser.show(scaleRendererBounds(bounds)));
  ipcMain.handle("browser:hide", () => services.browser.hide());
  ipcMain.handle("browser:navigate", (_event, url: string) => services.browser.navigate(url));
  ipcMain.handle("browser:back", () => services.browser.goBack());
  ipcMain.handle("browser:forward", () => services.browser.goForward());
  ipcMain.handle("browser:refresh", () => services.browser.refresh());
  ipcMain.handle("browser:captureScreenshot", () => services.browser.captureScreenshot());
  ipcMain.handle("browser:toggleAnnotation", () => services.browser.toggleAnnotation());
  ipcMain.handle("browser:setBounds", (_event, bounds: Rectangle) =>
    services.browser.setBounds(scaleRendererBounds(bounds)),
  );
  ipcMain.handle("browser:snapshot", () => services.browser.snapshot());

  ipcMain.handle("chromeBridge:status", () => services.chromeBridge.status());
  ipcMain.handle("chromeBridge:start", () => services.chromeBridge.start());
  ipcMain.handle("chromeBridge:stop", () => services.chromeBridge.stop());
  ipcMain.handle("chromeBridge:restart", () => services.chromeBridge.restart());
  ipcMain.handle("chromeBridge:openExtensionOptions", () => services.chromeBridge.openExtensionOptions());
}
