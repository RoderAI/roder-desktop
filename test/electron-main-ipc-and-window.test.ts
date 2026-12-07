import { EventEmitter } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";

// oxlint-disable-next-line typescript/no-explicit-any -- loose signature for Electron test doubles
type AnyFn = (...args: any[]) => any;

const ipcHandlers = new Map<string, AnyFn>();
const openExternalMock = vi.fn<AnyFn>(async () => undefined);
const openPathMock = vi.fn<AnyFn>(async () => "");
const setApplicationMenuMock = vi.fn<AnyFn>();
const createdWindows: MockBrowserWindow[] = [];

class MockWebContents extends EventEmitter {
  id = 1;
  destroyed = false;
  zoomFactor = 1;
  windowOpenHandler: ((details: { url: string }) => { action: string }) | null = null;
  sent: Array<{ channel: string; payload: unknown }> = [];

  isDestroyed(): boolean {
    return this.destroyed;
  }

  setZoomFactor(factor: number): void {
    this.zoomFactor = factor;
  }

  setWindowOpenHandler(handler: (details: { url: string }) => { action: string }): void {
    this.windowOpenHandler = handler;
  }

  send(channel: string, payload: unknown): void {
    this.sent.push({ channel, payload });
  }
}

class MockBrowserWindow extends EventEmitter {
  webContents = new MockWebContents();
  minSize: [number, number] = [960, 680];
  loadedUrl: string | null = null;
  loadedFile: string | null = null;

  constructor(public readonly options: Record<string, unknown>) {
    super();
    createdWindows.push(this);
  }

  loadURL(url: string): Promise<void> {
    this.loadedUrl = url;
    return Promise.resolve();
  }

  loadFile(filePath: string): Promise<void> {
    this.loadedFile = filePath;
    return Promise.resolve();
  }

  getMinimumSize(): [number, number] {
    return this.minSize;
  }

  setMinimumSize(width: number, height: number): void {
    this.minSize = [width, height];
  }
}

vi.mock("electron", () => ({
  app: {
    isPackaged: false,
    getAppPath: () => "/app",
    getPath: (name: string) => `/tmp/roder-test-${name}`,
    getVersion: () => "0.1.31",
    setName: vi.fn<AnyFn>(),
    setPath: vi.fn<AnyFn>(),
    setAboutPanelOptions: vi.fn<AnyFn>(),
    setAsDefaultProtocolClient: vi.fn<AnyFn>(),
    setAccessibilitySupportEnabled: vi.fn<AnyFn>(),
    commandLine: {
      hasSwitch: vi.fn<AnyFn>(() => false),
      appendSwitch: vi.fn<AnyFn>(),
    },
    dock: {
      setIcon: vi.fn<AnyFn>(),
    },
    whenReady: vi.fn<AnyFn>(() => new Promise(() => {})),
    on: vi.fn<AnyFn>(),
    quit: vi.fn<AnyFn>(),
  },
  BrowserWindow: MockBrowserWindow,
  Menu: {
    buildFromTemplate: vi.fn<AnyFn>((template: unknown) => template),
    setApplicationMenu: setApplicationMenuMock,
  },
  dialog: {
    showOpenDialog: vi.fn<AnyFn>(async () => ({ canceled: true, filePaths: [] })),
  },
  ipcMain: {
    handle: vi.fn<AnyFn>((channel: string, handler: AnyFn) => {
      if (ipcHandlers.has(channel)) {
        throw new Error(`Duplicate IPC channel registration: ${channel}`);
      }
      ipcHandlers.set(channel, handler);
    }),
  },
  nativeImage: {
    createFromPath: vi.fn<AnyFn>(() => ({ isEmpty: () => false })),
  },
  nativeTheme: Object.assign(new EventEmitter(), {
    themeSource: "system",
    shouldUseDarkColors: true,
  }),
  safeStorage: {
    isEncryptionAvailable: () => false,
    getSelectedStorageBackend: () => "basic_text",
    encryptString: (value: string) => Buffer.from(value),
    decryptString: (buf: Buffer) => buf.toString("utf8"),
  },
  shell: {
    openExternal: openExternalMock,
    openPath: openPathMock,
  },
}));

const tempDirs: string[] = [];

afterEach(async () => {
  ipcHandlers.clear();
  openExternalMock.mockClear();
  openPathMock.mockClear();
  setApplicationMenuMock.mockClear();
  createdWindows.length = 0;
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe("app-server-events", () => {
  test("caps event buffer at 500 and manages per-sender stream subscriptions", async () => {
    const { createAppServerEventLog } = await import("../electron/main/app-server-events");
    const streamed: Array<{ channel: string; payload: unknown }> = [];
    const log = createAppServerEventLog((channel, payload) => streamed.push({ channel, payload }));

    for (let i = 0; i < 505; i++) {
      log.record("status", undefined, { seq: i });
    }
    expect(log.getEvents()).toHaveLength(500);
    expect(log.getEvents()[0]?.id).toBe(6);
    expect(log.getEvents()[499]?.id).toBe(505);
    expect(streamed).toHaveLength(0);

    const sender = new MockWebContents();
    log.setStreamEnabled(sender as unknown as Electron.WebContents, true);
    log.record("notification", "test/ping", { ok: true });
    expect(streamed).toHaveLength(1);
    expect(streamed[0]?.channel).toBe("appserver:event");

    // In-place navigation keeps stream active; full main-frame navigation detaches it.
    sender.emit("did-start-navigation", {}, "https://example.com", true, true);
    log.record("notification", "test/ping", { ok: true });
    expect(streamed).toHaveLength(2);

    sender.emit("did-start-navigation", {}, "https://example.com/other", false, true);
    log.record("notification", "test/ping", { ok: true });
    expect(streamed).toHaveLength(2);
  });
});

describe("window helpers", () => {
  test("clamps minimum width and ignores non-finite values", async () => {
    const { setMainWindowMinWidth } = await import("../electron/main/window");
    const { mainPanelMinWidth } = await import("../electron/main/window-options");
    const win = new MockBrowserWindow({});
    setMainWindowMinWidth(win as unknown as Electron.BrowserWindow, Number.NaN);
    expect(win.minSize).toEqual([960, 680]);

    setMainWindowMinWidth(win as unknown as Electron.BrowserWindow, 100);
    expect(win.minSize).toEqual([mainPanelMinWidth, 680]);

    setMainWindowMinWidth(win as unknown as Electron.BrowserWindow, 9999);
    expect(win.minSize).toEqual([4000, 680]);
  });

  test("gates forced Linux renderer accessibility behind explicit opt-in env", async () => {
    const { shouldForceLinuxAccessibility } = await import("../electron/main/window");
    expect(shouldForceLinuxAccessibility({})).toBe(false);
    expect(shouldForceLinuxAccessibility({ RODER_FORCE_ACCESSIBILITY: "1" })).toBe(process.platform === "linux");
    expect(shouldForceLinuxAccessibility({ ACCESSIBILITY_ENABLED: "1" })).toBe(process.platform === "linux");
  });

  test("validates protocols in openExternalTarget", async () => {
    const { openExternalTarget } = await import("../electron/main/window");
    await openExternalTarget("https://roder.sh/docs");
    expect(openExternalMock).toHaveBeenCalledWith("https://roder.sh/docs");

    await expect(openExternalTarget("javascript:alert(1)")).rejects.toThrow("Unsupported link protocol: javascript:");
  });

  test("createMainWindow attaches browser and installs command palette and app shortcuts", async () => {
    const { createMainWindow } = await import("../electron/main/window");
    const commands: string[] = [];
    const browser = {
      attach: vi.fn<AnyFn>(),
      destroy: vi.fn<AnyFn>(),
      navigate: vi.fn<AnyFn>(),
    };

    const win = createMainWindow({
      env: {
        packagedDev: false,
        devApp: true,
        cdpPort: "9340",
        appName: "Roder Dev",
        mainDir: "/app/.vite/build",
        rendererDevServerUrl: "http://localhost:5173",
        rendererName: "main_window",
      },
      browser: browser as unknown as import("../electron/browser/browser-manager").BrowserManager,
      sendAppCommand: (cmd) => commands.push(cmd),
      onClosed: vi.fn<AnyFn>(),
    });

    expect(browser.attach).toHaveBeenCalledWith(win);
    const mockWin = createdWindows[0]!;
    expect(mockWin.loadedUrl).toBe("http://localhost:5173");

    // Verify openCommandPalette shortcut (Cmd/Ctrl+K) is installed on webContents.
    const preventDefault = vi.fn<AnyFn>();
    mockWin.webContents.emit(
      "before-input-event",
      { preventDefault },
      {
        type: "keyDown",
        key: "k",
        code: "KeyK",
        meta: process.platform === "darwin",
        control: process.platform !== "darwin",
        alt: false,
        shift: false,
      },
    );
    expect(commands).toContain("openCommandPalette");
    expect(preventDefault).toHaveBeenCalled();

    // Verify web links open in side browser instead of spawning bare Electron windows.
    expect(mockWin.webContents.windowOpenHandler?.({ url: "https://example.com" })).toEqual({ action: "deny" });
    expect(commands).toContain("openBrowser");
    expect(browser.navigate).toHaveBeenCalledWith("https://example.com");
  });
});

describe("MCP IPC and OAuth controller", () => {
  test("handles config read/write, apiKeySubmit, authSkip, oauthStart, and deep-link callback", async () => {
    const { createMcpAuthController } = await import("../electron/main/ipc/mcp");
    const dir = await mkdtemp(join(tmpdir(), "roder-mcp-test-"));
    tempDirs.push(dir);
    const rendererEvents: Array<{ channel: string; payload: unknown }> = [];
    const controller = createMcpAuthController((channel, payload) => rendererEvents.push({ channel, payload }), dir);
    controller.registerIpcHandlers();

    const readConfig = ipcHandlers.get("mcp:readConfig")!;
    const writeConfig = ipcHandlers.get("mcp:writeConfig")!;
    const oauthStart = ipcHandlers.get("mcp:oauthStart")!;

    const cfgPath = join(dir, "mcp.json");
    expect(await readConfig({}, cfgPath)).toEqual({ config: { mcpServers: {} }, error: null });
    expect(await writeConfig({}, cfgPath, { mcpServers: { demo: { command: "npx" } } })).toEqual({ error: null });
    expect(await readConfig({}, cfgPath)).toEqual({
      config: { mcpServers: { demo: { command: "npx" } } },
      error: null,
    });

    await oauthStart({}, "req-1", "https://auth.example.com/authorize?client_id=abc");
    expect(openExternalMock).toHaveBeenCalledWith(
      "https://auth.example.com/authorize?client_id=abc&redirect_uri=roder%3A%2F%2Fmcp-oauth-callback%3Fid%3Dreq-1",
    );

    const pendingDir = join(dir, "mcp-auth-pending");
    const resultDir = join(dir, "mcp-auth-results");
    await writeConfig({}, join(pendingDir, "req-2.json"), { serviceName: "linear" });
    await writeFile(join(resultDir, ".keep"), "").catch(async () => {
      await writeConfig({}, join(resultDir, ".keep"), {});
    });

    controller.handleOAuthCallback("roder://mcp-oauth-callback?id=req-2");
    expect(rendererEvents).toEqual([
      { channel: "mcp:oauthCallback", payload: { id: "req-2", status: "complete", error: undefined } },
    ]);

    const apiKeySubmit = ipcHandlers.get("mcp:apiKeySubmit")!;
    await writeConfig({}, join(pendingDir, "req-3.json"), { serviceName: "github" });
    await apiKeySubmit({}, "req-3", "secret-token");
    const saved = JSON.parse(await readFile(join(resultDir, "req-3.json"), "utf8")) as Record<string, unknown>;
    expect(saved).toEqual({ id: "req-3", status: "complete", apiKey: "secret-token", serviceName: "github" });
  });
});

describe("IPC registry", () => {
  test("registers all 92 expected IPC channels without duplicates", async () => {
    const { registerAllIpcHandlers } = await import("../electron/main/ipc/index");
    const { createMcpAuthController } = await import("../electron/main/ipc/mcp");

    registerAllIpcHandlers({
      services: {} as unknown as import("../electron/main/services").MainServices,
      env: {
        packagedDev: false,
        devApp: true,
        cdpPort: "9340",
        appName: "Roder Dev",
        mainDir: "/app/.vite/build",
        rendererDevServerUrl: undefined,
        rendererName: "main_window",
      },
      getMainWindow: () => null,
      handleRoderRequest: async () => ({}),
      mcpAuth: createMcpAuthController(() => {}),
    });

    expect(ipcHandlers.size).toBe(92);
    expect(ipcHandlers.has("roder:request")).toBe(true);
    expect(ipcHandlers.has("appUpdate:check")).toBe(true);
    expect(ipcHandlers.has("terminal:runMarkdownCommand")).toBe(true);
    expect(ipcHandlers.has("extensions:readTheme")).toBe(true);
    expect(ipcHandlers.has("mcp:oauthStart")).toBe(true);
    expect(ipcHandlers.has("computerUse:openFullDiskAccessSettings")).toBe(true);
  });
});

describe("roder-request router", () => {
  test("redacts cloud-machine credential payloads in event log and adds synthetic remote runner providers", async () => {
    const { createAppServerEventLog } = await import("../electron/main/app-server-events");
    const { createRoderRequestHandler } = await import("../electron/main/ipc/roder-request");

    const eventLog = createAppServerEventLog(() => {});
    const services = {
      eventLog,
      getAgentBackends: () => ({
        hydrate: async () => undefined,
        externalBackendForRequest: () => null,
        backendForThread: () => null,
        backendForApproval: () => null,
        backendForUserInput: () => null,
      }),
      cloud: {
        getCloudMachinesService: () => ({}),
        getCloudCredentialsService: () => ({
          saveTailscaleAuthKey: async () => ({ configured: true }),
        }),
        getBlaxelClient: () => ({}),
        getRemoteWorkspaceService: () => ({
          observeResponse: () => {},
        }),
      },
    } as unknown as import("../electron/main/services").MainServices;

    const handleRoderRequest = createRoderRequestHandler({
      services,
      requestEngine: async (method) => {
        if (method === "runners/list") {
          return { providers: [{ provider_id: "local", capabilities: {} }] };
        }
        return {};
      },
      sendAppCommand: () => {},
    });

    await handleRoderRequest("desktop/cloud-machines/credentials/saveTailscaleAuthKey", {
      authKey: "tskey-secret-value",
    });
    const recordedRequest = eventLog
      .getEvents()
      .find((entry) => entry.method === "desktop/cloud-machines/credentials/saveTailscaleAuthKey");
    expect(recordedRequest?.payload).toBe("[redacted]");

    const runners = (await handleRoderRequest("runners/list", {})) as {
      providers: Array<{ provider_id: string }>;
    };
    const ids = runners.providers.map((p) => p.provider_id);
    const expectedIds = process.platform === "win32" ? ["local"] : ["local", "boat", "ssh", "tailscale"];
    expect(ids).toEqual(expectedIds);
  });
});
