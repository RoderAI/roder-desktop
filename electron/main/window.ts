import { app, BrowserWindow, nativeImage, nativeTheme, shell } from "electron";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { BrowserManager } from "../browser/browser-manager";
import { rendererZoomFactor } from "./renderer-scale";
import {
  installNewProjectShortcut,
  installNewThreadShortcut,
  installOpenCommandPaletteShortcut,
  installOpenFileSearchShortcut,
  installOpenSettingsShortcut,
  type AppCommand,
} from "./shortcuts";
import { resolveUserDataDir } from "./user-data-dir";
import { mainPanelMinWidth, mainWindowMinHeight, mainWindowMinWidth } from "./window-options";

export type AppEnvironment = {
  packagedDev: boolean;
  devApp: boolean;
  cdpPort: string;
  appName: string;
  mainDir: string;
  rendererDevServerUrl: string | undefined;
  rendererName: string;
};

export function resolveAppEnvironment(
  mainDir: string,
  rendererDevServerUrl: string | undefined,
  rendererName: string,
): AppEnvironment {
  const packagedDev = app.isPackaged && existsSync(join(process.resourcesPath, "icon-dev.png"));
  const devApp = packagedDev || !app.isPackaged;
  const cdpPort = process.env.RODER_DESKTOP_CDP_PORT || (packagedDev ? "9341" : devApp ? "9340" : "9334");
  const appName = devApp ? "Roder Dev" : "Roder";
  return {
    packagedDev,
    devApp,
    cdpPort,
    appName,
    mainDir,
    rendererDevServerUrl,
    rendererName,
  };
}

export function configureAppStartup(env: AppEnvironment): void {
  app.setName(env.appName);
  // Keep the live-reload, packaged dev, and release Chromium profiles separate. A dev app can be
  // pointed at a throwaway profile with RODER_DESKTOP_USER_DATA_DIR (see user-data-dir.ts).
  const userDataDir = resolveUserDataDir({
    env: process.env,
    appData: app.getPath("appData"),
    devApp: env.devApp,
    packagedDev: env.packagedDev,
  });
  if (userDataDir) {
    app.setPath("userData", userDataDir);
  }
  app.setAboutPanelOptions({ applicationName: env.appName });
  if (!app.commandLine.hasSwitch("remote-debugging-port")) {
    app.commandLine.appendSwitch("remote-debugging-port", env.cdpPort);
  }
  // Chromium only auto-selects gnome-libsecret for GNOME/XFCE/Unity desktops and falls back to
  // basic_text on Hyprland/Sway/i3/etc. even when org.freedesktop.secrets (gnome-keyring-daemon)
  // is active. Opt non-KDE Linux desktops into gnome-libsecret so OS-backed safeStorage works;
  // if no secret service is running, safeStorage still fails closed.
  if (
    process.platform === "linux" &&
    !app.commandLine.hasSwitch("password-store") &&
    !/\b(?:kde|plasma|lxqt)\b/iu.test(process.env.XDG_CURRENT_DESKTOP ?? "") &&
    Boolean(process.env.DBUS_SESSION_BUS_ADDRESS || process.env.XDG_RUNTIME_DIR)
  ) {
    app.commandLine.appendSwitch("password-store", "gnome-libsecret");
  }
  if (shouldForceLinuxAccessibility()) {
    app.commandLine.appendSwitch("force-renderer-accessibility");
  }
}

export function shouldForceLinuxAccessibility(env: NodeJS.ProcessEnv = process.env): boolean {
  return process.platform === "linux" && (env.RODER_FORCE_ACCESSIBILITY === "1" || env.ACCESSIBILITY_ENABLED === "1");
}

export function currentAppearance(): "dark" | "light" {
  return nativeTheme.shouldUseDarkColors ? "dark" : "light";
}

export async function openExternalTarget(value: string): Promise<void> {
  const target = new URL(value);
  if (target.protocol === "file:") {
    const result = await shell.openPath(fileURLToPath(target));
    if (result) {
      throw new Error(result);
    }
    return;
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    throw new Error(`Unsupported link protocol: ${target.protocol}`);
  }
  await shell.openExternal(target.toString());
}

export function appIconPath(devApp: boolean): string {
  const resources = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), "resources");
  return join(resources, devApp ? "icon-dev.png" : "icon.png");
}

export function rendererEntryUrl(env: Pick<AppEnvironment, "mainDir" | "rendererDevServerUrl" | "rendererName">): URL {
  return new URL(
    env.rendererDevServerUrl ?? pathToFileURL(join(env.mainDir, `../renderer/${env.rendererName}/index.html`)).href,
  );
}

export function setMainWindowMinWidth(mainWindow: BrowserWindow | null, width: number): void {
  if (!mainWindow || !Number.isFinite(width)) {
    return;
  }
  // The renderer derives this from the sidebar + readable main column (never the right panel).
  // Clamp defensively so a bad value can never wedge the window at an unusable size.
  const clampedWidth = Math.round(Math.min(4000, Math.max(mainPanelMinWidth, width)));
  const [, currentMinHeight] = mainWindow.getMinimumSize();
  mainWindow.setMinimumSize(clampedWidth, currentMinHeight || mainWindowMinHeight);
}

export function createMainWindow(deps: {
  env: AppEnvironment;
  browser: BrowserManager;
  sendAppCommand: (command: AppCommand) => void;
  onClosed: () => void;
}): BrowserWindow {
  const { env, browser, sendAppCommand, onClosed } = deps;
  nativeTheme.themeSource = "system";
  const appIcon = nativeImage.createFromPath(appIconPath(env.devApp));

  if (process.platform === "darwin" && app.dock) {
    app.dock.setIcon(appIcon);
  }

  const win = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: mainWindowMinWidth,
    minHeight: mainWindowMinHeight,
    title: env.appName,
    icon: appIcon,
    autoHideMenuBar: process.platform !== "darwin",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "hidden",
    titleBarOverlay:
      process.platform === "win32"
        ? {
            color: "#171717",
            symbolColor: "#e5e5e5",
            height: 38,
          }
        : undefined,
    trafficLightPosition: { x: 18, y: 18 },
    backgroundColor: currentAppearance() === "dark" ? "#171717" : "#f5f5f4",
    webPreferences: {
      preload: join(env.mainDir, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (env.rendererDevServerUrl) {
    void win.loadURL(env.rendererDevServerUrl);
  } else {
    void win.loadFile(join(env.mainDir, `../renderer/${env.rendererName}/index.html`));
  }

  win.webContents.on("did-finish-load", () => {
    win.webContents.setZoomFactor(rendererZoomFactor);
  });
  // Never spawn bare Electron windows from the renderer: web links go to the side browser, the rest to the OS.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/iu.test(url)) {
      sendAppCommand("openBrowser");
      browser.navigate(url);
    } else {
      void openExternalTarget(url).catch(() => undefined);
    }
    return { action: "deny" };
  });
  installNewProjectShortcut(win.webContents, () => sendAppCommand("newProject"));
  installNewThreadShortcut(win.webContents, () => sendAppCommand("newThread"));
  installOpenSettingsShortcut(win.webContents, () => sendAppCommand("openSettings"));
  installOpenFileSearchShortcut(win.webContents, () => sendAppCommand("openFileSearch"));
  installOpenCommandPaletteShortcut(win.webContents, () => sendAppCommand("openCommandPalette"));

  win.on("closed", () => {
    browser.destroy();
    onClosed();
  });
  browser.attach(win);
  return win;
}
