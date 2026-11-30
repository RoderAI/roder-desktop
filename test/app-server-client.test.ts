import type { EventEmitter } from "node:events";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

type MockStream = EventEmitter & { setEncoding: (encoding: string) => void };
type MockStdin = EventEmitter & {
  write: (line: string, callback?: (error?: Error | null) => void) => boolean;
};
type MockChildProcess = EventEmitter & {
  stdin: MockStdin;
  stdout: MockStream;
  stderr: MockStream;
  kill: ReturnType<typeof vi.fn<(signal?: NodeJS.Signals) => boolean>>;
  exitCode: number | null;
  signalCode: NodeJS.Signals | null;
  writtenMethods: string[];
};
type SpawnMock = (
  command: string,
  args: string[],
  options: { env?: Record<string, string | undefined> },
) => MockChildProcess;
type ExecFileMock = (
  command: string,
  args: string[],
  options: { env?: Record<string, string | undefined>; timeout?: number },
  callback: (error: Error | null, stdout: string) => void,
) => void;

const mockState = vi.hoisted(() => ({
  app: {
    isPackaged: false,
    getVersion: vi.fn<() => string>(() => "1.2.3"),
  },
  existsSync: vi.fn<() => boolean>(() => true),
  statSync: vi.fn<() => { mtimeMs: number }>(() => ({ mtimeMs: 1_700_000_000_000 })),
  spawned: [] as Array<{ command: string; args: string[] }>,
  execFileCalls: [] as Array<{ command: string; args: string[] }>,
  schemaResponses: [] as Array<{ error: Error | null; stdout: string }>,
  defaultSchemaStdout: JSON.stringify({
    methods: [{ method: "initialize" }, { method: "thread/list" }, { method: "turn/start" }],
  }),
  requests: [] as Array<{ id: number; method: string; params: unknown }>,
  children: [] as MockChildProcess[],
  silentMethods: new Set<string>(),
}));

vi.mock("electron", () => ({
  app: mockState.app,
}));

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    existsSync: mockState.existsSync,
    statSync: mockState.statSync,
  };
});

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  const { EventEmitter: NodeEventEmitter } = await import("node:events");

  return {
    ...actual,
    spawn: vi.fn<SpawnMock>((command, args) => {
      const stdout = new NodeEventEmitter() as MockStream;
      const stderr = new NodeEventEmitter() as MockStream;
      const stdin = new NodeEventEmitter() as MockStdin;
      const child = new NodeEventEmitter() as MockChildProcess;

      stdout.setEncoding = vi.fn<(encoding: string) => void>();
      stderr.setEncoding = vi.fn<(encoding: string) => void>();
      child.stdout = stdout;
      child.stderr = stderr;
      child.exitCode = null;
      child.signalCode = null;
      child.kill = vi.fn<(signal?: NodeJS.Signals) => boolean>(() => true);
      child.writtenMethods = [];
      stdin.write = vi.fn<MockStdin["write"]>((line, callback) => {
        const request = JSON.parse(line.trim());
        mockState.requests.push(request);
        child.writtenMethods.push(request.method);
        queueMicrotask(() => {
          callback?.();
          if (!mockState.silentMethods.has(request.method)) {
            stdout.emit("data", `${JSON.stringify({ id: request.id, result: { ok: true } })}\n`);
          }
        });
        return true;
      });
      child.stdin = stdin;

      mockState.spawned.push({ command, args });
      mockState.children.push(child);
      return child;
    }),
    execFile: vi.fn<ExecFileMock>((command, args, _options, callback) => {
      mockState.execFileCalls.push({ command, args });
      const next = mockState.schemaResponses.shift();
      queueMicrotask(() => {
        if (next) {
          callback(next.error, next.stdout);
        } else {
          callback(null, mockState.defaultSchemaStdout);
        }
      });
      return {} as never;
    }),
  };
});

beforeEach(() => {
  vi.resetModules();
  mockState.app.isPackaged = false;
  mockState.app.getVersion.mockReturnValue("1.2.3");
  mockState.existsSync.mockReturnValue(true);
  mockState.statSync.mockReturnValue({ mtimeMs: 1_700_000_000_000 });
  mockState.spawned.length = 0;
  mockState.execFileCalls.length = 0;
  mockState.schemaResponses.length = 0;
  mockState.requests.length = 0;
  mockState.children.length = 0;
  mockState.silentMethods.clear();
  Object.defineProperty(process, "resourcesPath", {
    value: "/tmp/roder-test-resources",
    configurable: true,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

function respond(child: MockChildProcess, id: number, result: unknown): void {
  child.stdout.emit("data", `${JSON.stringify({ id, result })}\n`);
}

function crashChild(child: MockChildProcess, code = 1): void {
  child.exitCode = code;
  child.emit("exit", code, null);
}

test("waits for startup initialize handshake to complete before sending non-initialize requests", async () => {
  const { RoderAppServerClient } = await import("../electron/roder/app-server-client");

  mockState.silentMethods.add("initialize");
  const client = new RoderAppServerClient();
  const startPromise = client.start();

  await vi.waitFor(() => expect(mockState.children).toHaveLength(1));
  const [child] = mockState.children;
  expect(child.writtenMethods).toEqual(["initialize"]);
  expect(client.status().state).toBe("starting");

  // Issue a request while child already exists but initialize handshake has not finished.
  const listPromise = client.request("thread/list", {});
  await Promise.resolve();
  await Promise.resolve();

  // Must NOT have sent thread/list ahead of initialize completion.
  expect(child.writtenMethods).toEqual(["initialize"]);

  const initRequest = mockState.requests.find((request) => request.method === "initialize");
  expect(initRequest).toBeDefined();
  respond(child, initRequest!.id, { capabilities: {} });

  await expect(startPromise).resolves.toMatchObject({ state: "ready" });
  await expect(listPromise).resolves.toEqual({ ok: true });
  expect(child.writtenMethods).toEqual(["initialize", "thread/list"]);
});

test("auto-recovers on unexpected exit with bounded exponential backoff (300ms, 1000ms, 2500ms)", async () => {
  vi.useFakeTimers();
  const { RoderAppServerClient } = await import("../electron/roder/app-server-client");

  const client = new RoderAppServerClient();
  await client.start();
  expect(mockState.children).toHaveLength(1);

  // Crash #1 -> restart after 300ms
  crashChild(mockState.children[0], 1);
  expect(client.status().state).toBe("stopped");
  await vi.advanceTimersByTimeAsync(299);
  expect(mockState.children).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(mockState.children).toHaveLength(2);
  expect(client.status().state).toBe("ready");

  // Crash #2 -> restart after 1000ms
  crashChild(mockState.children[1], 1);
  await vi.advanceTimersByTimeAsync(999);
  expect(mockState.children).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(mockState.children).toHaveLength(3);
  expect(client.status().state).toBe("ready");

  // Crash #3 -> restart after 2500ms
  crashChild(mockState.children[2], 1);
  await vi.advanceTimersByTimeAsync(2_499);
  expect(mockState.children).toHaveLength(3);
  await vi.advanceTimersByTimeAsync(1);
  expect(mockState.children).toHaveLength(4);
  expect(client.status().state).toBe("ready");

  // Crash #4 -> bounded at 3 restarts, no 5th spawn
  crashChild(mockState.children[3], 1);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(mockState.children).toHaveLength(4);
  expect(client.status().state).toBe("stopped");
});

test("resets crash retry budget after 30s of healthy ready uptime", async () => {
  vi.useFakeTimers();
  const { RoderAppServerClient } = await import("../electron/roder/app-server-client");

  const client = new RoderAppServerClient();
  await client.start();

  // Exhaust 2 retries quickly
  crashChild(mockState.children[0], 1);
  await vi.advanceTimersByTimeAsync(300);
  expect(mockState.children).toHaveLength(2);

  crashChild(mockState.children[1], 1);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(mockState.children).toHaveLength(3);
  expect(client.status().state).toBe("ready");

  // Stay healthy for 30s -> retry counter resets
  await vi.advanceTimersByTimeAsync(30_000);

  // Next crash should restart after 300ms again (not 2500ms)
  crashChild(mockState.children[2], 1);
  await vi.advanceTimersByTimeAsync(300);
  expect(mockState.children).toHaveLength(4);
  expect(client.status().state).toBe("ready");
});

test("stop() suppresses auto-recovery and escalates to SIGKILL after 3000ms if child hangs", async () => {
  vi.useFakeTimers();
  const { RoderAppServerClient } = await import("../electron/roder/app-server-client");

  const client = new RoderAppServerClient();
  await client.start();
  const hungChild = mockState.children[0];

  await client.stop();
  expect(hungChild.kill).toHaveBeenCalledTimes(1);
  expect(hungChild.kill).toHaveBeenLastCalledWith();

  await vi.advanceTimersByTimeAsync(2_999);
  expect(hungChild.kill).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(1);
  expect(hungChild.kill).toHaveBeenCalledTimes(2);
  expect(hungChild.kill).toHaveBeenLastCalledWith("SIGKILL");

  // No auto-restart even after waiting long enough
  await vi.advanceTimersByTimeAsync(10_000);
  expect(mockState.children).toHaveLength(1);
});

test("stop() cancels the SIGKILL fallback when the child exits cleanly in time", async () => {
  vi.useFakeTimers();
  const { RoderAppServerClient } = await import("../electron/roder/app-server-client");

  const client = new RoderAppServerClient();
  await client.start();
  const cleanChild = mockState.children[0];

  await client.stop();
  expect(cleanChild.kill).toHaveBeenCalledTimes(1);

  cleanChild.exitCode = 0;
  cleanChild.emit("exit", 0, null);

  await vi.advanceTimersByTimeAsync(5_000);
  expect(cleanChild.kill).toHaveBeenCalledTimes(1);
});

test("caches probeSupportedMethods by binaryPath:mtimeMs and evicts failed probes", async () => {
  const { RoderAppServerClient, probeSupportedMethods } = await import("../electron/roder/app-server-client");

  // Native and external clients sharing the same binary+mtime share one schema probe.
  const nativeClient = new RoderAppServerClient();
  const externalClient = new RoderAppServerClient({ backend: "antigravity" });
  const [nativeStatus, externalStatus] = await Promise.all([nativeClient.start(), externalClient.start()]);

  expect(nativeStatus.appServerMethods).toEqual(["initialize", "thread/list", "turn/start"]);
  expect(externalStatus.appServerMethods).toEqual(["initialize", "thread/list", "turn/start"]);
  expect(mockState.execFileCalls).toHaveLength(1);

  // Updating binary mtime busts the cache.
  mockState.statSync.mockReturnValue({ mtimeMs: 1_700_000_005_000 });
  const refreshed = await probeSupportedMethods("/tmp/custom-roder");
  expect(refreshed).toEqual(["initialize", "thread/list", "turn/start"]);
  expect(mockState.execFileCalls).toHaveLength(2);

  // Failed probe returns [] and evicts so the next attempt retries.
  mockState.statSync.mockReturnValue({ mtimeMs: 1_700_000_009_000 });
  mockState.schemaResponses.push({ error: new Error("temporary failure"), stdout: "" });
  expect(await probeSupportedMethods("/tmp/custom-roder")).toEqual([]);
  expect(mockState.execFileCalls).toHaveLength(3);

  // Retry succeeds now that the failed entry was evicted.
  expect(await probeSupportedMethods("/tmp/custom-roder")).toEqual(["initialize", "thread/list", "turn/start"]);
  expect(mockState.execFileCalls).toHaveLength(4);
});

test("scans large multi-line and split stdout chunks accurately in order", async () => {
  const { RoderAppServerClient } = await import("../electron/roder/app-server-client");

  const client = new RoderAppServerClient();
  const received: number[] = [];
  client.on("notification", (notification: { method: string; params: { index: number } }) => {
    if (notification.method === "item/agentMessage/delta") {
      received.push(notification.params.index);
    }
  });
  await client.start();

  const [child] = mockState.children;
  const total = 500;
  const lines = Array.from({ length: total }, (_, index) =>
    JSON.stringify({ method: "item/agentMessage/delta", params: { index } }),
  );
  const fullPayload = `\n${lines.join("\n")}\n`;
  // Emit in arbitrary split chunks crossing JSON boundaries.
  const splitA = Math.floor(fullPayload.length / 3);
  const splitB = Math.floor((fullPayload.length * 2) / 3);
  child.stdout.emit("data", fullPayload.slice(0, splitA));
  child.stdout.emit("data", fullPayload.slice(splitA, splitB));
  child.stdout.emit("data", fullPayload.slice(splitB));

  expect(received).toHaveLength(total);
  expect(received[0]).toBe(0);
  expect(received[total - 1]).toBe(total - 1);
  expect(received).toEqual(Array.from({ length: total }, (_, index) => index));
});
