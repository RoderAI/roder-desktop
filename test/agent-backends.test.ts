import { EventEmitter } from "node:events";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AgentBackendsManager,
  findAntigravityRuntime,
  findCodexRuntime,
  findExternalBackendRuntime,
  resolveAntigravitySetupCommand,
  resolveCodexSetupCommand,
  runtimePathExtraEnv,
  type AgentBackendsSnapshot,
  type ExternalBackendClient,
} from "../electron/roder/agent-backends";
import { normalizeExternalBackendModels, type ExternalAgentBackendId } from "../electron/roder/desktop-backend";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NativeModelPicker } from "../src/components/native-model-picker";
import { buildModelPickerGroups, chooseModelPickerItem } from "../src/lib/model-picker";

// oxlint-disable-next-line typescript/no-explicit-any -- loose signature for test doubles
type AnyFn = (...args: any[]) => any;

class FakeBackendClient extends EventEmitter implements ExternalBackendClient {
  start = vi.fn<AnyFn>().mockResolvedValue({ state: "ready" });
  request = vi.fn<AnyFn>();
  stop = vi.fn<AnyFn>().mockResolvedValue(undefined);
}

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "roder-agent-backends-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("CLI runtime discovery", () => {
  it("finds Pi in a packaged launch's user executable directory", () => {
    const root = makeTempDir();
    const bin = join(root, ".local", "bin");
    const executable = join(bin, "pi");
    mkdirSync(bin, { recursive: true });
    writeFileSync(executable, "#!/bin/sh\nexit 0\n");
    chmodSync(executable, 0o755);
    expect(findExternalBackendRuntime("pi", { env: {}, homeDir: root, platform: "linux" })).toBe(executable);
  });

  it("prefers Roder's managed Antigravity runtime over agy on PATH", () => {
    const root = makeTempDir();
    const managedDir = join(root, "roder", "tools", "antigravity", "linux_amd64");
    const versionDir = join(managedDir, "versions", "1.5.18");
    const managedBin = join(versionDir, "antigravity");
    mkdirSync(versionDir, { recursive: true });
    writeFileSync(managedBin, "#!/bin/sh\necho 1.5.18\n");
    chmodSync(managedBin, 0o755);
    writeFileSync(join(managedDir, "active.json"), JSON.stringify({ release: "1.5.18" }));

    const pathDir = join(root, "bin");
    const pathBin = join(pathDir, "agy");
    mkdirSync(pathDir, { recursive: true });
    writeFileSync(pathBin, "#!/bin/sh\necho 1.5.1\n");
    chmodSync(pathBin, 0o755);

    const found = findAntigravityRuntime({
      env: { RODER_CONFIG_DIR: join(root, "roder"), PATH: pathDir },
      homeDir: root,
      platform: "linux",
      arch: "x64",
    });

    expect(found).toBe(managedBin);
  });

  it("ignores unsafe release names in active.json and falls back to common user install directories", () => {
    const root = makeTempDir();
    const managedDir = join(root, "roder", "tools", "antigravity", "darwin_arm64");
    mkdirSync(managedDir, { recursive: true });
    writeFileSync(join(managedDir, "active.json"), JSON.stringify({ release: "../escape" }));

    const miseShims = join(root, ".local", "share", "mise", "shims");
    const agyBin = join(miseShims, "agy");
    mkdirSync(miseShims, { recursive: true });
    writeFileSync(agyBin, "#!/bin/sh\necho 1.5.18\n");
    chmodSync(agyBin, 0o755);

    const found = findAntigravityRuntime({
      env: { RODER_CONFIG_DIR: join(root, "roder"), PATH: "/usr/bin:/bin" },
      homeDir: root,
      platform: "darwin",
      arch: "arm64",
    });

    expect(found).toBe(agyBin);
    expect(runtimePathExtraEnv({ PATH: "/usr/bin:/bin" }, found)).toEqual({
      PATH: `${miseShims}:/usr/bin:/bin`,
    });
  });

  it("discovers codex CLI in common user install folders for packaged macOS/Linux launches", () => {
    const root = makeTempDir();
    const wrappersDir = join(root, ".local", "share", "mise", "command-wrappers", "bin");
    const codexBin = join(wrappersDir, "codex");
    mkdirSync(wrappersDir, { recursive: true });
    writeFileSync(codexBin, "#!/bin/sh\necho 0.172.0\n");
    chmodSync(codexBin, 0o755);

    const found = findCodexRuntime({
      env: { PATH: "/usr/bin:/bin" },
      homeDir: root,
      platform: "darwin",
    });
    expect(found).toBe(codexBin);
  });
});

describe("Setup commands", () => {
  it("resolves Antigravity login vs guided install commands", () => {
    expect(
      resolveAntigravitySetupCommand({
        binaryPath: "/app/resources/bin/roder",
        runtimePath: "/usr/local/bin/agy",
        mode: "login",
      }),
    ).toEqual({
      executable: "/app/resources/bin/roder",
      args: ["auth", "login", "antigravity"],
      mode: "login",
    });

    expect(
      resolveAntigravitySetupCommand({
        binaryPath: "/app/resources/bin/roder",
        runtimePath: null,
        mode: "login",
      }),
    ).toEqual({
      executable: "/app/resources/bin/roder",
      args: ["--backend", "antigravity"],
      mode: "install",
    });
  });

  it("resolves Codex login command and throws a clear install error when codex CLI is missing", () => {
    expect(resolveCodexSetupCommand({ runtimePath: "/usr/local/bin/codex" })).toEqual({
      executable: "/usr/local/bin/codex",
      args: ["login"],
    });
    expect(() => resolveCodexSetupCommand({ runtimePath: null })).toThrow(/npm i -g @openai\/codex/);
  });
});

describe("AgentBackendsManager", () => {
  it("routes Pi's history, tree and retry RPCs but does not save temporary threads", async () => {
    const client = new FakeBackendClient();
    const storagePath = join(makeTempDir(), "backends.json");
    const thread = { id: "pi-private", model: "local/fixture", modelProvider: "pi" };
    let resumed = false;
    client.request.mockImplementation(async (method: string) => {
      if (method === "model/list") return { models: [{ id: "local/fixture", modelProvider: "pi" }] };
      if (method === "thread/start") return { thread };
      if (method === "thread/history/read") return { thread, before: "previous", hasMore: true };
      if (method === "thread/resume") {
        resumed = true;
        return { history: { thread } };
      }
      if (method === "thread/session_entries") {
        if (!resumed) throw new Error(`unknown backend thread ${thread.id}`);
        return { threadId: thread.id, entries: [], leafId: null };
      }
      if (method === "turn/start" || method === "turn/abort_retry") return { turnId: "turn" };
      if (method === "thread/unload") return { unloaded: true };
      throw new Error(`Unexpected Pi request ${method}`);
    });
    const manager = new AgentBackendsManager({
      createClient: () => client,
      findRuntime: () => "/bin/pi",
      storagePath,
    });
    await manager.selectBackend("pi");
    const params = { workspaceId: "local", cwd: "/project", ephemeral: true, reasoning: "medium" };
    await manager.handleRequest("pi", "thread/start", { ...params, agentBackend: "pi" });
    expect(client.request).toHaveBeenCalledWith("thread/start", params);
    const history = { threadId: thread.id, before: "now" };
    expect(manager.externalBackendForRequest("thread/history/read", history)).toBe("pi");
    await expect(manager.handleRequest("pi", "thread/history/read", history)).resolves.toMatchObject({
      before: "previous",
      hasMore: true,
      thread: { ...thread, agentBackend: "pi" },
    });
    expect(client.request).toHaveBeenCalledWith("thread/history/read", history);
    await manager.handleRequest("pi", "thread/session_entries", { threadId: thread.id });
    expect(client.request.mock.calls.slice(-2)).toEqual([
      ["thread/resume", { threadId: thread.id, limit: 1 }],
      ["thread/session_entries", { threadId: thread.id }],
    ]);
    const tree = { threadId: thread.id, cursor: "root" };
    await manager.handleRequest("pi", "thread/session_entries", tree);
    expect(client.request.mock.calls.slice(-2)).toEqual([
      ["thread/session_entries", { threadId: thread.id }],
      ["thread/session_entries", tree],
    ]);
    const turn = { threadId: thread.id, prompt: "Private prompt" };
    await manager.handleRequest("pi", "turn/start", turn);
    expect(client.request).toHaveBeenCalledWith("turn/start", { ...turn, policyMode: "bypass" });
    const retry = { threadId: thread.id, expectedTurnId: "turn" };
    await manager.handleRequest("pi", "turn/abort_retry", retry);
    expect(client.request).toHaveBeenCalledWith("turn/abort_retry", retry);
    expect(readFileSync(storagePath, "utf8")).not.toMatch(/pi-private|Private prompt/u);
    await manager.handleRequest("pi", "thread/unload", { threadId: thread.id });
    expect(manager.backendForThread(thread.id)).toBeNull();
  });

  it("keeps interactive Claude threads, history and terminal commands on the Claude sidecar", async () => {
    const client = new FakeBackendClient();
    const usage = { prompt_tokens: 35, completion_tokens: 5, total_tokens: 40 };
    const thread = { id: "claude-thread", model: "haiku", turns: [{ id: "turn", usage }] };
    const history = { thread, hasMore: true, before: "turn" };
    client.request.mockImplementation(async (method: string, params?: { answers?: Record<string, string> }) => {
      if (method === "model/list") return { models: [{ id: "haiku", modelProvider: "claude-code" }] };
      if (method === "thread/start") return { thread };
      if (method === "thread/history/read") return history;
      if (method === "thread/terminal/input") return { ok: true };
      if (method === "turn/start") return { turnId: "turn" };
      if (method === "turn/steer") return { turnId: "turn" };
      if (method === "thread/resolve_user_input") {
        if (!params?.answers?.["1"]) throw new Error("Answer every question");
        return {};
      }
      throw new Error(`Unexpected Claude method ${method}`);
    });
    const manager = new AgentBackendsManager({
      createClient: () => client,
      findRuntime: () => "/bin/claude",
      checkClaudeAuth: async () => true,
    });
    await manager.selectBackend("claude-code");
    expect(
      manager.externalBackendForRequest("thread/start", { modelProvider: "claude-code", agentBackend: "roder" }),
    ).toBeNull();
    await manager.handleRequest("claude-code", "thread/start", {
      workspaceId: "local",
      cwd: "/project",
      model: "fable",
      reasoning: "xhigh",
    });
    expect(client.request).toHaveBeenCalledWith("thread/start", {
      workspaceId: "local",
      cwd: "/project",
      model: "fable",
      reasoning: "xhigh",
    });
    expect(manager.backendForThread(thread.id)).toBe("claude-code");
    expect(manager.externalBackendForRequest("model/select", { threadId: thread.id })).toBe("claude-code");
    client.emit("notification", { method: "thread/approvalRequested", params: { approvalId: "trust" } });
    expect(manager.backendForApproval("trust")).toBe("claude-code");
    client.emit("notification", { method: "thread/userInputRequested", params: { requestId: "question" } });
    expect(manager.backendForUserInput("question")).toBe("claude-code");
    await expect(
      manager.handleRequest("claude-code", "thread/resolve_user_input", { requestId: "question", answers: {} }),
    ).rejects.toThrow("Answer every question");
    expect(manager.backendForUserInput("question")).toBe("claude-code");
    await manager.handleRequest("claude-code", "thread/resolve_user_input", {
      requestId: "question",
      answers: { "1": "Blue" },
    });
    expect(manager.backendForUserInput("question")).toBeNull();
    const page = await manager.handleRequest("claude-code", "thread/history/read", {
      threadId: thread.id,
      before: "later",
    });
    expect(page).toMatchObject({ ...history, thread: { ...thread, agentBackend: "claude-code" } });
    await manager.handleRequest("claude-code", "turn/start", {
      threadId: thread.id,
      prompt: "hi",
      model: "fable",
      reasoning: "xhigh",
      policyMode: "bypass",
    });
    expect(client.request).toHaveBeenCalledWith("turn/start", {
      threadId: thread.id,
      prompt: "hi",
      model: "fable",
      reasoning: "xhigh",
    });
    const steer = { threadId: thread.id, expectedTurnId: "turn", prompt: "Correction" };
    await expect(manager.handleRequest("claude-code", "turn/steer", steer)).resolves.toEqual({ turnId: "turn" });
    expect(client.request).toHaveBeenCalledWith("turn/steer", steer);
    const menu = { threadId: thread.id, input: { kind: "command", command: "workflows" } };
    await expect(manager.handleRequest("claude-code", "thread/terminal/input", menu)).resolves.toEqual({ ok: true });
    expect(client.request).toHaveBeenCalledWith("thread/terminal/input", menu);
  });

  it("asks for Claude sign-in before starting the sidecar or listing its models", async () => {
    const createClient = vi.fn<() => FakeBackendClient>(() => new FakeBackendClient());
    const manager = new AgentBackendsManager({
      createClient,
      findRuntime: () => "/bin/claude",
      checkClaudeAuth: async () => false,
    });
    await expect(manager.selectBackend("claude-code")).rejects.toThrow(/not signed in/);
    expect(createClient).not.toHaveBeenCalled();
  });

  it("supports selecting, persisting, and switching between Roder, Codex, and Antigravity backends", async () => {
    const storagePath = join(makeTempDir(), "agent-backends.json");
    const codexClient = new FakeBackendClient();
    const antigravityClient = new FakeBackendClient();

    codexClient.request.mockImplementation(async (method: string) => {
      if (method === "model/list") {
        return {
          models: [
            {
              id: "gpt-6.2-sol",
              name: "GPT-6.2-Sol",
              modelProvider: "codex",
              defaultReasoningEffort: "high",
              reasoningEfforts: ["low", "medium", "high"],
              isDefault: true,
            },
          ],
        };
      }
      throw new Error(`Unexpected codex method ${method}`);
    });
    antigravityClient.request.mockImplementation(async (method: string) => {
      if (method === "model/list") {
        return {
          models: [
            {
              id: "gemini-3.1-pro",
              name: "Gemini 3.1 Pro",
              modelProvider: "antigravity",
              defaultReasoningEffort: "high",
              reasoningEfforts: ["low", "high"],
              isDefault: true,
            },
          ],
        };
      }
      throw new Error(`Unexpected antigravity method ${method}`);
    });

    const snapshots: AgentBackendsSnapshot[] = [];
    const manager = new AgentBackendsManager({
      createClient: (backend) => (backend === "codex" ? codexClient : antigravityClient),
      findRuntime: (backend) => (backend === "codex" ? "/usr/local/bin/codex" : "/usr/local/bin/agy"),
      storagePath,
      onChanged: (snapshot) => snapshots.push(snapshot),
    });

    expect(manager.getActiveBackend()).toBe("roder");

    const codexSnap = await manager.selectBackend("codex");
    expect(codexSnap.activeBackend).toBe("codex");
    expect(codexSnap.backends.codex).toMatchObject({
      connected: true,
      modelCount: 1,
      models: [{ id: "gpt-6.2-sol", modelProvider: "codex" }],
    });

    const agSnap = await manager.selectBackend("antigravity");
    expect(agSnap.activeBackend).toBe("antigravity");
    expect(agSnap.backends.antigravity).toMatchObject({
      connected: true,
      modelCount: 1,
      models: [{ id: "gemini-3.1-pro", modelProvider: "antigravity" }],
    });

    // Persisted activeBackend survives restart.
    const reloaded = new AgentBackendsManager({
      createClient: (backend) => (backend === "codex" ? codexClient : antigravityClient),
      findRuntime: () => "/usr/local/bin/agy",
      storagePath,
    });
    await reloaded.hydrate();
    expect(reloaded.getActiveBackend()).toBe("antigravity");
    expect(snapshots.length).toBeGreaterThanOrEqual(2);
  });

  it("routes threads, history reads, approvals, and persistence independently for Codex and Antigravity", async () => {
    const storagePath = join(makeTempDir(), "agent-backends.json");
    const clients: Record<ExternalAgentBackendId, FakeBackendClient> = {
      codex: new FakeBackendClient(),
      antigravity: new FakeBackendClient(),
    };

    for (const backend of ["codex", "antigravity"] as const) {
      const modelId = backend === "codex" ? "gpt-6.2-sol" : "gemini-3.1-pro";
      const threadId = backend === "codex" ? "codex-thread-1" : "ag-thread-1";
      clients[backend].request.mockImplementation(async (method: string, params: Record<string, unknown>) => {
        if (method === "model/list") {
          return { models: [{ id: modelId, name: modelId, modelProvider: backend, isDefault: true }] };
        }
        if (method === "thread/start") {
          return {
            model: modelId,
            modelProvider: backend,
            reasoning: "high",
            cwd: params.cwd,
            workspaceId: params.workspaceId,
            rootId: params.rootId,
            thread: {
              id: threadId,
              preview: "",
              modelProvider: backend,
              model: modelId,
              createdAt: 1700000000,
              updatedAt: 1700000000,
              status: { type: "idle", activeTurnId: null, activeFlags: [] },
              cwd: params.cwd,
              workspaceId: params.workspaceId,
              rootId: params.rootId,
            },
          };
        }
        if (method === "thread/read") {
          return {
            thread: {
              id: params.threadId,
              preview: "",
              modelProvider: backend,
              model: modelId,
              createdAt: 1700000000,
              updatedAt: 1700000020,
              status: { type: "idle", activeTurnId: null, activeFlags: [] },
              cwd: "",
              workspaceId: "",
              rootId: "",
              turns: [],
            },
          };
        }
        if (method === "turn/start") return { turnId: `${backend}-turn-1` };
        if (method === "thread/resolve_approval") return { resolved: true };
        if (method === "thread/archive") return { threadId: params.threadId, archived: true };
        throw new Error(`Unexpected ${backend} method ${method}`);
      });
    }

    const manager = new AgentBackendsManager({
      createClient: (backend) => clients[backend],
      findRuntime: (backend) => `/usr/local/bin/${backend === "codex" ? "codex" : "agy"}`,
      storagePath,
    });

    await expect(
      manager.handleRequest("codex", "thread/start", { desktopCloudMachineId: "machine-1" }),
    ).rejects.toThrow(/remote cloud machines/i);

    const codexStarted = (await manager.handleRequest("codex", "thread/start", {
      model: "gpt-6.2-sol",
      workspaceId: "ws-1",
      rootId: "root-1",
      cwd: "/repo/app",
      initialPrompt: "Run Codex backend",
    })) as { thread: { id: string; agentBackend: string } };
    expect(codexStarted.thread).toMatchObject({ id: "codex-thread-1", agentBackend: "codex" });

    const agStarted = (await manager.handleRequest("antigravity", "thread/start", {
      model: "gemini-3.1-pro",
      workspaceId: "ws-1",
      rootId: "root-1",
      cwd: "/repo/app",
      initialPrompt: "Run Antigravity backend",
    })) as { thread: { id: string; agentBackend: string } };
    expect(agStarted.thread).toMatchObject({ id: "ag-thread-1", agentBackend: "antigravity" });

    for (const [backend, threadId] of [
      ["codex", "codex-thread-1"],
      ["antigravity", "ag-thread-1"],
    ] as const) {
      await manager.handleRequest(backend, "turn/start", { threadId, prompt: "Continue", policyMode: "plan" });
      expect(clients[backend].request).toHaveBeenCalledWith("turn/start", {
        threadId,
        prompt: "Continue",
        policyMode: "bypass",
      });
    }

    // Approvals route back to the exact sidecar that emitted them.
    clients.codex.emit("notification", {
      method: "thread/approval_requested",
      params: { threadId: "codex-thread-1", approvalId: "codex-appr-1" },
    });
    clients.antigravity.emit("notification", {
      method: "thread/approval_requested",
      params: { threadId: "ag-thread-1", approvalId: "ag-appr-1" },
    });
    expect(manager.backendForApproval("codex-appr-1")).toBe("codex");
    expect(manager.backendForApproval("ag-appr-1")).toBe("antigravity");
    await manager.handleRequest("codex", "thread/resolve_approval", { approvalId: "codex-appr-1", approved: true });
    expect(manager.backendForApproval("codex-appr-1")).toBeNull();

    // Restarted manager hydrates BOTH Codex and Antigravity threads and translates thread/history/read.
    const restarted = new AgentBackendsManager({
      createClient: (backend) => clients[backend],
      findRuntime: () => "/usr/local/bin/tool",
      storagePath,
    });
    await restarted.hydrate();
    expect(restarted.backendForThread("codex-thread-1")).toBe("codex");
    expect(restarted.backendForThread("ag-thread-1")).toBe("antigravity");

    const mergedList = restarted.mergeThreadList({ data: [] }, { limit: 50 });
    expect(mergedList.data?.map((thread) => `${thread.agentBackend}:${thread.id}`).sort()).toEqual([
      "antigravity:ag-thread-1",
      "codex:codex-thread-1",
    ]);

    const codexHistory = (await restarted.handleRequest("codex", "thread/history/read", {
      threadId: "codex-thread-1",
    })) as { thread: { workspaceId: string; rootId: string; cwd: string; agentBackend: string }; hasMore: boolean };
    expect(codexHistory).toMatchObject({
      hasMore: false,
      thread: { workspaceId: "ws-1", rootId: "root-1", cwd: "/repo/app", agentBackend: "codex" },
    });

    await restarted.handleRequest("codex", "thread/archive", { threadId: "codex-thread-1" });
    expect(restarted.backendForThread("codex-thread-1")).toBeNull();
  });

  it("falls back to roder and clears models when logging out of the active backend", async () => {
    const client = new FakeBackendClient();
    client.request.mockResolvedValue({
      models: [{ id: "gemini-3.1-pro", name: "Gemini 3.1 Pro", modelProvider: "antigravity" }],
    });
    const runLogoutCommand = vi.fn<(backend: ExternalAgentBackendId) => Promise<void>>().mockResolvedValue(undefined);
    const manager = new AgentBackendsManager({
      createClient: () => client,
      findRuntime: () => "/usr/local/bin/agy",
      runLogoutCommand,
    });

    await manager.selectBackend("antigravity");
    expect(manager.getActiveBackend()).toBe("antigravity");

    const afterLogout = await manager.logoutBackend("antigravity");
    expect(client.stop).toHaveBeenCalledOnce();
    expect(runLogoutCommand).toHaveBeenCalledWith("antigravity");
    expect(afterLogout.activeBackend).toBe("roder");
    expect(afterLogout.backends.antigravity.connected).toBe(false);
  });

  it("steers an active Antigravity turn by interrupting, waiting for completion, and starting the steered turn", async () => {
    const client = new FakeBackendClient();
    let activeTurn: string | null = "ag-turn-1";
    const forwarded: Array<{ method: string; params: unknown }> = [];
    const seenMethods: string[] = [];

    client.request.mockImplementation(async (method: string, params?: Record<string, unknown>) => {
      seenMethods.push(method);
      if (method === "model/list") {
        return {
          models: [{ id: "gemini-3.1-pro", name: "Gemini 3.1 Pro", modelProvider: "antigravity", isDefault: true }],
        };
      }
      if (method === "turn/steer") {
        throw new Error("Antigravity already has an active turn");
      }
      if (method === "turn/interrupt") {
        setTimeout(() => {
          activeTurn = null;
          client.emit("notification", {
            method: "turn/completed",
            params: { threadId: "ag-thread-1", turn: { id: "ag-turn-1", status: "interrupted" } },
          });
          client.emit("notification", {
            method: "thread/status/changed",
            params: { threadId: "ag-thread-1", status: { type: "idle", activeTurnId: null, activeFlags: [] } },
          });
        }, 10);
        return { turnId: params?.turnId ?? "ag-turn-1" };
      }
      if (method === "turn/start") {
        if (activeTurn) {
          throw new Error("Antigravity already has an active turn");
        }
        activeTurn = "ag-turn-2";
        return { turnId: "ag-turn-2" };
      }
      throw new Error(`Unexpected method ${method}`);
    });

    const manager = new AgentBackendsManager({
      createClient: () => client,
      findRuntime: () => "/usr/local/bin/agy",
      onNotification: (payload) => forwarded.push(payload),
    });

    await manager.selectBackend("antigravity");
    const steered = (await manager.handleRequest("antigravity", "turn/steer", {
      threadId: "ag-thread-1",
      expectedTurnId: "ag-turn-1",
      prompt: "is it implemented?",
    })) as { turnId: string };

    expect(steered).toEqual({ turnId: "ag-turn-2" });
    expect(seenMethods).toEqual(["model/list", "turn/steer", "turn/interrupt", "turn/start"]);
    // Intermediate idle thread/status/changed is suppressed while steering replaces the turn.
    expect(forwarded.some((item) => item.method === "thread/status/changed")).toBe(false);
    expect(forwarded.some((item) => item.method === "turn/completed")).toBe(true);

    // Direct turn/start also recovers seamlessly if Antigravity still holds an active turn.
    const started = (await manager.handleRequest("antigravity", "turn/start", {
      threadId: "ag-thread-1",
      prompt: "switch focus now",
    })) as { turnId: string };
    expect(started).toEqual({ turnId: "ag-turn-2" });
  });

  it("normalizes 0.4.34 external backend model catalogs and preserves legacy fixtures", () => {
    expect(
      normalizeExternalBackendModels(
        [
          { backend: "antigravity", modelProvider: "google", id: "gemini-2.5-pro", isDefault: true },
          { backend: "antigravity", modelProvider: "anthropic", id: "claude-sonnet-4-5" },
          { backend: "codex", modelProvider: "openai", id: "gpt-6.2-sol" },
        ],
        "antigravity",
      ),
    ).toEqual([
      { backend: "antigravity", modelProvider: "google", id: "gemini-2.5-pro", isDefault: true },
      { backend: "antigravity", modelProvider: "anthropic", id: "claude-sonnet-4-5" },
    ]);

    expect(
      normalizeExternalBackendModels(
        [{ backend: "pi", modelProvider: "anthropic", id: "claude-sonnet-4-5", isDefault: true }],
        "pi",
      ),
    ).toEqual([
      {
        backend: "pi",
        modelProvider: "anthropic",
        id: "anthropic/claude-sonnet-4-5",
        rawId: "claude-sonnet-4-5",
        isDefault: true,
      },
    ]);

    expect(normalizeExternalBackendModels([{ id: "local/fixture", modelProvider: "pi" }], "pi")).toEqual([
      { id: "local/fixture", modelProvider: "pi" },
    ]);
  });

  it("handles 0.4.34 external model/list payloads across connectBackend, providers/select, model/select, and thread/start", async () => {
    const clients: Record<ExternalAgentBackendId, FakeBackendClient> = {
      antigravity: new FakeBackendClient(),
      pi: new FakeBackendClient(),
      codex: new FakeBackendClient(),
      "claude-code": new FakeBackendClient(),
    };

    clients.antigravity.request.mockImplementation(async (method: string, params?: Record<string, unknown>) => {
      if (method === "model/list") {
        return {
          models: [
            {
              backend: "antigravity",
              modelProvider: "google",
              id: "gemini-2.5-pro",
              name: "Gemini 2.5 Pro",
              defaultReasoningEffort: "high",
              reasoningEfforts: ["low", "high"],
              isDefault: true,
            },
            {
              backend: "antigravity",
              modelProvider: "anthropic",
              id: "claude-sonnet-4-5",
              name: "Claude Sonnet 4.5",
              defaultReasoningEffort: "medium",
              reasoningEfforts: ["low", "medium", "high"],
            },
          ],
        };
      }
      if (method === "providers/select" || method === "model/select") {
        return { ok: true, params };
      }
      if (method === "thread/start") {
        return {
          model: params?.model ?? "gemini-2.5-pro",
          modelProvider: "google",
          thread: {
            id: "ag-0434-thread",
            preview: "",
            modelProvider: "google",
            model: params?.model ?? "gemini-2.5-pro",
            createdAt: 1700000000,
            updatedAt: 1700000000,
            status: { type: "idle", activeTurnId: null, activeFlags: [] },
            cwd: params?.cwd ?? "/repo",
          },
        };
      }
      throw new Error(`Unexpected antigravity method ${method}`);
    });

    clients.pi.request.mockImplementation(async (method: string, params?: Record<string, unknown>) => {
      if (method === "model/list") {
        return {
          models: [
            {
              backend: "pi",
              modelProvider: "anthropic",
              id: "claude-sonnet-4-5",
              name: "Claude Sonnet 4.5",
              defaultReasoningEffort: "medium",
              reasoningEfforts: ["low", "medium", "high"],
              isDefault: true,
            },
          ],
        };
      }
      if (method === "providers/select" || method === "model/select") {
        return { ok: true, params };
      }
      if (method === "thread/start") {
        return {
          model: "claude-sonnet-4-5",
          modelProvider: "anthropic",
          thread: {
            id: "pi-0434-thread",
            preview: "",
            modelProvider: "anthropic",
            model: "claude-sonnet-4-5",
            createdAt: 1700000000,
            updatedAt: 1700000000,
            status: { type: "idle", activeTurnId: null, activeFlags: [] },
            cwd: params?.cwd ?? "/repo",
          },
        };
      }
      throw new Error(`Unexpected pi method ${method}`);
    });

    clients.codex.request.mockImplementation(async (method: string, params?: Record<string, unknown>) => {
      if (method === "model/list") {
        return {
          models: [
            {
              backend: "codex",
              modelProvider: "openai",
              id: "gpt-6.2-sol",
              name: "GPT-6.2-Sol",
              defaultReasoningEffort: "high",
              reasoningEfforts: ["medium", "high"],
              isDefault: true,
            },
          ],
        };
      }
      if (method === "providers/select" || method === "model/select") {
        return { ok: true, params };
      }
      if (method === "thread/start") {
        return {
          model: "gpt-6.2-sol",
          modelProvider: "openai",
          thread: {
            id: "codex-0434-thread",
            preview: "",
            modelProvider: "openai",
            model: "gpt-6.2-sol",
            createdAt: 1700000000,
            updatedAt: 1700000000,
            status: { type: "idle", activeTurnId: null, activeFlags: [] },
            cwd: params?.cwd ?? "/repo",
          },
        };
      }
      throw new Error(`Unexpected codex method ${method}`);
    });

    const manager = new AgentBackendsManager({
      createClient: (backend) => clients[backend],
      findRuntime: (backend) => `/usr/local/bin/${backend}`,
    });

    const agStatus = await manager.connectBackend("antigravity");
    expect(agStatus).toMatchObject({
      connected: true,
      modelCount: 2,
      models: [
        { id: "gemini-2.5-pro", backend: "antigravity", modelProvider: "antigravity" },
        { id: "claude-sonnet-4-5", backend: "antigravity", modelProvider: "antigravity" },
      ],
    });
    // Force-refresh reuses normalizeExternalBackendModels as well.
    const agRefreshed = await manager.connectBackend("antigravity", { forceRefresh: true, notifyOnChange: true });
    expect(agRefreshed.modelCount).toBe(2);

    const piStatus = await manager.connectBackend("pi");
    expect(piStatus).toMatchObject({
      connected: true,
      modelCount: 1,
      models: [{ id: "anthropic/claude-sonnet-4-5", backend: "pi", modelProvider: "pi" }],
    });

    const codexStatus = await manager.connectBackend("codex");
    expect(codexStatus).toMatchObject({
      connected: true,
      modelCount: 1,
      models: [{ id: "gpt-6.2-sol", backend: "codex", modelProvider: "codex" }],
    });

    // Antigravity: providers/select and model/select rewrite provider to real underlying provider.
    await manager.handleRequest("antigravity", "providers/select", {
      provider: "antigravity",
      model: "gemini-2.5-pro",
      reasoning: "high",
      agentBackend: "antigravity",
    });
    expect(clients.antigravity.request).toHaveBeenCalledWith("providers/select", {
      backend: "antigravity",
      provider: "google",
      model: "gemini-2.5-pro",
      reasoning: "high",
    });

    await manager.handleRequest("antigravity", "model/select", {
      selection: {
        type: "manual",
        provider: "antigravity",
        model: "claude-sonnet-4-5",
        reasoning: "medium",
      },
      threadId: "ag-0434-thread",
    });
    expect(clients.antigravity.request).toHaveBeenCalledWith("model/select", {
      selection: {
        type: "manual",
        backend: "antigravity",
        provider: "anthropic",
        model: "claude-sonnet-4-5",
        reasoning: "medium",
      },
      threadId: "ag-0434-thread",
    });

    // Pi: in-slot normalized model and out-of-slot provider/model both rewrite to backend + provider + raw id.
    await manager.handleRequest("pi", "providers/select", {
      provider: "pi",
      model: "anthropic/claude-sonnet-4-5",
      reasoning: "high",
    });
    expect(clients.pi.request).toHaveBeenCalledWith("providers/select", {
      backend: "pi",
      provider: "anthropic",
      model: "claude-sonnet-4-5",
      reasoning: "high",
    });

    await manager.handleRequest("pi", "model/select", {
      selection: {
        type: "manual",
        provider: "pi",
        model: "openai/gpt-5",
        reasoning: "low",
      },
      threadId: "pi-0434-thread",
    });
    expect(clients.pi.request).toHaveBeenCalledWith("model/select", {
      selection: {
        type: "manual",
        backend: "pi",
        provider: "openai",
        model: "gpt-5",
        reasoning: "low",
      },
      threadId: "pi-0434-thread",
    });

    // Codex: providers/select and model/select rewrite provider to openai.
    await manager.handleRequest("codex", "providers/select", {
      provider: "codex",
      model: "gpt-6.2-sol",
    });
    expect(clients.codex.request).toHaveBeenCalledWith("providers/select", {
      backend: "codex",
      provider: "openai",
      model: "gpt-6.2-sol",
    });

    await manager.handleRequest("codex", "model/select", {
      selection: {
        type: "manual",
        provider: "codex",
        model: "gpt-6.2-sol",
        reasoning: "high",
      },
    });
    expect(clients.codex.request).toHaveBeenCalledWith("model/select", {
      selection: {
        type: "manual",
        backend: "codex",
        provider: "openai",
        model: "gpt-6.2-sol",
        reasoning: "high",
      },
    });

    // thread/start across Antigravity, Pi, and Codex.
    const agThread = (await manager.handleRequest("antigravity", "thread/start", {
      model: "claude-sonnet-4-5",
      cwd: "/repo",
    })) as { thread: { id: string; agentBackend: string; modelProvider: string; model: string } };
    expect(clients.antigravity.request).toHaveBeenCalledWith("thread/start", {
      model: "claude-sonnet-4-5",
      cwd: "/repo",
    });
    expect(agThread.thread).toMatchObject({
      id: "ag-0434-thread",
      agentBackend: "antigravity",
      modelProvider: "antigravity",
      model: "claude-sonnet-4-5",
    });

    const piThread = (await manager.handleRequest("pi", "thread/start", {
      model: "anthropic/claude-sonnet-4-5",
      cwd: "/repo",
    })) as { thread: { id: string; agentBackend: string; modelProvider: string; model: string } };
    expect(clients.pi.request).toHaveBeenCalledWith("thread/start", {
      model: "anthropic/claude-sonnet-4-5",
      cwd: "/repo",
    });
    expect(piThread.thread).toMatchObject({
      id: "pi-0434-thread",
      agentBackend: "pi",
      modelProvider: "pi",
      model: "anthropic/claude-sonnet-4-5",
    });

    const codexThread = (await manager.handleRequest("codex", "thread/start", {
      model: "gpt-6.2-sol",
      cwd: "/repo",
    })) as { thread: { id: string; agentBackend: string; modelProvider: string; model: string } };
    expect(clients.codex.request).toHaveBeenCalledWith("thread/start", {
      model: "gpt-6.2-sol",
      cwd: "/repo",
    });
    expect(codexThread.thread).toMatchObject({
      id: "codex-0434-thread",
      agentBackend: "codex",
      modelProvider: "codex",
      model: "gpt-6.2-sol",
    });
  });

  it("forwards legacy external model selection unchanged when model/list omits backend", async () => {
    const client = new FakeBackendClient();
    client.request.mockImplementation(async (method: string, params?: Record<string, unknown>) => {
      if (method === "model/list") {
        return { models: [{ id: "gemini-3.1-pro", modelProvider: "antigravity", isDefault: true }] };
      }
      if (method === "providers/select" || method === "model/select") {
        return { ok: true, params };
      }
      throw new Error(`Unexpected method ${method}`);
    });
    const manager = new AgentBackendsManager({
      createClient: () => client,
      findRuntime: () => "/usr/local/bin/agy",
    });
    await manager.connectBackend("antigravity");

    await manager.handleRequest("antigravity", "providers/select", {
      provider: "antigravity",
      model: "gemini-3.1-pro",
    });
    expect(client.request).toHaveBeenCalledWith("providers/select", {
      provider: "antigravity",
      model: "gemini-3.1-pro",
    });

    await manager.handleRequest("antigravity", "model/select", {
      selection: { type: "manual", provider: "antigravity", model: "gemini-3.1-pro" },
    });
    expect(client.request).toHaveBeenCalledWith("model/select", {
      selection: { type: "manual", provider: "antigravity", model: "gemini-3.1-pro" },
    });
  });

  it("preserves real upstreamProvider & canonical modelRef on external backend models and enables 1-step cross-backend selection", async () => {
    const agClient = new FakeBackendClient();
    const codexClient = new FakeBackendClient();
    agClient.request.mockImplementation(async (method: string) => {
      if (method === "model/list") {
        return {
          models: [
            {
              backend: "antigravity",
              modelProvider: "google",
              id: "gemini-2.5-pro",
              name: "Gemini 2.5 Pro",
              isDefault: true,
            },
            {
              backend: "antigravity",
              modelProvider: "anthropic",
              id: "claude-sonnet-4-5",
              name: "Claude Sonnet 4.5",
            },
          ],
        };
      }
      return {};
    });
    codexClient.request.mockImplementation(async (method: string) => {
      if (method === "model/list") {
        return {
          models: [
            {
              backend: "codex",
              modelProvider: "openai",
              id: "gpt-6.2-sol",
              name: "GPT-6.2-Sol",
              isDefault: true,
            },
          ],
        };
      }
      return {};
    });

    const manager = new AgentBackendsManager({
      createClient: (backend) => (backend === "codex" ? codexClient : agClient),
      findRuntime: (backend) => `/usr/local/bin/${backend}`,
    });

    const agStatus = await manager.connectBackend("antigravity");
    const codexStatus = await manager.connectBackend("codex");

    expect(agStatus.models).toMatchObject([
      {
        id: "gemini-2.5-pro",
        backend: "antigravity",
        modelProvider: "antigravity",
        upstreamProvider: "google",
        modelRef: "antigravity/google/gemini-2.5-pro",
      },
      {
        id: "claude-sonnet-4-5",
        backend: "antigravity",
        modelProvider: "antigravity",
        upstreamProvider: "anthropic",
        modelRef: "antigravity/anthropic/claude-sonnet-4-5",
      },
    ]);
    expect(codexStatus.models[0]).toMatchObject({
      id: "gpt-6.2-sol",
      backend: "codex",
      modelProvider: "codex",
      upstreamProvider: "openai",
      modelRef: "codex/openai/gpt-6.2-sol",
    });

    // NativeModelPicker groups Antigravity models by real upstreamProvider (Google, Anthropic)
    // and exposes Codex under "Other connected backends" with canonical modelRef.
    const pickerHtml = renderToStaticMarkup(
      React.createElement(NativeModelPicker, {
        models: agStatus.models,
        otherBackendModels: codexStatus.models,
        selectedModel: "gemini-2.5-pro",
        selectedModelProvider: "antigravity",
        onDismiss: () => undefined,
        onSelect: () => undefined,
      }),
    );
    expect(pickerHtml).toContain(">Google<");
    expect(pickerHtml).toContain(">Anthropic<");
    expect(pickerHtml).toContain("Other connected backends");
    expect(pickerHtml).toContain("codex/openai/gpt-6.2-sol");

    // buildModelPickerGroups + chooseModelPickerItem performs 1-step cross-backend selection.
    const groups = buildModelPickerGroups(
      agStatus.models,
      [{ id: "antigravity", name: "Antigravity", authType: "none", authenticated: true }],
      [],
      {
        activeBackend: "antigravity",
        agentBackends: { codex: codexStatus },
      },
    );
    expect(groups.map((group) => group.label)).toEqual(["Google", "Anthropic", "Other connected backends"]);
    const codexItem = groups[2]?.items[0];
    expect(codexItem?.type).toBe("model");

    const onCrossBackendChange = vi.fn<(backend: string, model: string, provider?: string) => void>();
    chooseModelPickerItem(codexItem!, {
      onChange: () => undefined,
      onAutoChange: () => undefined,
      onProviderSetup: () => undefined,
      onCrossBackendChange,
    });
    expect(onCrossBackendChange).toHaveBeenCalledWith("codex", "gpt-6.2-sol", "codex");
  });

  it("parks idle external sidecars after background catalog probe and reconnects lazily on demand", async () => {
    const spawned: Record<ExternalAgentBackendId, FakeBackendClient[]> = {
      codex: [],
      antigravity: [],
      "claude-code": [],
      pi: [],
    };
    const makeClient = (backend: ExternalAgentBackendId): FakeBackendClient => {
      const client = new FakeBackendClient();
      client.request.mockImplementation(async (method: string, params?: Record<string, unknown>) => {
        if (method === "model/list") {
          return {
            models: [{ id: `${backend}-model`, name: `${backend} model`, modelProvider: backend, isDefault: true }],
          };
        }
        if (method === "thread/list") {
          return { data: [] };
        }
        if (method === "thread/start") {
          return {
            thread: {
              id: `${backend}-lazy-thread`,
              model: `${backend}-model`,
              modelProvider: backend,
              cwd: params?.cwd ?? "/repo",
            },
          };
        }
        throw new Error(`Unexpected ${backend} method ${method}`);
      });
      spawned[backend].push(client);
      return client;
    };

    const manager = new AgentBackendsManager({
      createClient: makeClient,
      findRuntime: (backend) => `/usr/local/bin/${backend}`,
      checkClaudeAuth: async () => true,
    });

    manager.probeInBackground();
    await vi.waitFor(() => {
      expect(manager.getBackendStatus("codex").connected).toBe(true);
      expect(manager.getBackendStatus("pi").connected).toBe(true);
      expect(manager.getBackendStatus("claude-code").connected).toBe(true);
      expect(manager.getBackendStatus("antigravity").connected).toBe(true);
    });

    // Background probe cached every catalog and stopped every idle sidecar process.
    for (const backend of ["codex", "antigravity", "claude-code", "pi"] as const) {
      expect(spawned[backend]).toHaveLength(1);
      expect(spawned[backend][0]?.stop).toHaveBeenCalledOnce();
      expect(manager.getBackendStatus(backend).models).toHaveLength(1);
    }

    // Actual RPC on a parked backend transparently starts a fresh live client.
    const started = (await manager.handleRequest("codex", "thread/start", {
      model: "codex-model",
      cwd: "/repo",
    })) as { thread: { id: string } };
    expect(started.thread.id).toBe("codex-lazy-thread");
    expect(spawned.codex).toHaveLength(2);
    expect(spawned.codex[1]?.stop).not.toHaveBeenCalled();

    // Selecting a parked backend also brings up a live client, and switching back to roder parks it again.
    await manager.selectBackend("antigravity");
    expect(spawned.antigravity).toHaveLength(2);
    expect(spawned.antigravity[1]?.stop).not.toHaveBeenCalled();

    await manager.selectBackend("roder");
    expect(spawned.antigravity[1]?.stop).toHaveBeenCalledOnce();
    expect(manager.getBackendStatus("antigravity").connected).toBe(true);
  });

  it("discards cached catalogs written by a different Roder binary", async () => {
    const dir = mkdtempSync(join(tmpdir(), "roder-backends-cache-"));
    const storagePath = join(dir, "agent-backends.json");
    const findRuntime = (backend: string) => (backend === "antigravity" ? "/usr/local/bin/agy" : null);
    try {
      const first = new AgentBackendsManager({
        storagePath,
        findRuntime,
        catalogKey: () => "roder:1",
        createClient: () => {
          const client = new FakeBackendClient();
          client.request.mockImplementation(async (method: string) => {
            if (method === "model/list") {
              return { models: [{ id: "gemini-4-neon", name: "Neon", modelProvider: "antigravity" }] };
            }
            throw new Error(`Unexpected method ${method}`);
          });
          return client;
        },
      });
      await first.connectBackend("antigravity", { parkIfIdle: true });
      await vi.waitFor(() => expect(readFileSync(storagePath, "utf8")).toContain('"catalogKey": "roder:1"'));

      const same = new AgentBackendsManager({
        storagePath,
        findRuntime,
        catalogKey: () => "roder:1",
        createClient: () => new FakeBackendClient(),
      });
      await same.hydrate();
      expect(same.getBackendStatus("antigravity").connected).toBe(true);

      const upgraded = new AgentBackendsManager({
        storagePath,
        findRuntime,
        catalogKey: () => "roder:2",
        createClient: () => new FakeBackendClient(),
      });
      await upgraded.hydrate();
      expect(upgraded.getBackendStatus("antigravity").connected).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("notifies when a refreshed catalog changes efforts without changing model ids", async () => {
    let efforts = ["high"];
    const onChanged = vi.fn<(snapshot: unknown) => void>();
    const manager = new AgentBackendsManager({
      findRuntime: (backend) => (backend === "antigravity" ? "/usr/local/bin/agy" : null),
      onChanged,
      createClient: () => {
        const client = new FakeBackendClient();
        client.request.mockImplementation(async (method: string) => {
          if (method === "model/list") {
            return {
              models: [{ id: "gemini-4-neon", name: "Neon", modelProvider: "antigravity", reasoningEfforts: efforts }],
            };
          }
          throw new Error(`Unexpected method ${method}`);
        });
        return client;
      },
    });
    await manager.connectBackend("antigravity");
    onChanged.mockClear();
    efforts = ["low", "medium", "high", "xhigh"];
    await manager.connectBackend("antigravity", { forceRefresh: true, notifyOnChange: true });
    expect(onChanged).toHaveBeenCalled();
    expect(manager.getBackendStatus("antigravity").models[0]?.reasoningEfforts).toEqual(efforts);
  });

  it("restores cached external backend catalogs on hydrate and invalidates when runtimePath changes", async () => {
    const dir = mkdtempSync(join(tmpdir(), "roder-backends-cache-"));
    const storagePath = join(dir, "agent-backends.json");
    try {
      let firstSpawns = 0;
      const first = new AgentBackendsManager({
        storagePath,
        findRuntime: (backend) => (backend === "codex" ? "/usr/local/bin/codex" : null),
        createClient: () => {
          firstSpawns += 1;
          const client = new FakeBackendClient();
          client.request.mockImplementation(async (method: string) => {
            if (method === "model/list") {
              return { models: [{ id: "codex-1", name: "Codex 1", modelProvider: "codex", isDefault: true }] };
            }
            throw new Error(`Unexpected method ${method}`);
          });
          return client;
        },
      });

      await first.connectBackend("codex", { parkIfIdle: true });
      expect(firstSpawns).toBe(1);
      await vi.waitFor(() => {
        const saved = readFileSync(storagePath, "utf8");
        expect(saved).toContain("codex-1");
      });

      // Second launch with same runtimePath restores cached catalog without spawning a sidecar.
      let secondSpawns = 0;
      const second = new AgentBackendsManager({
        storagePath,
        findRuntime: (backend) => (backend === "codex" ? "/usr/local/bin/codex" : null),
        createClient: () => {
          secondSpawns += 1;
          return new FakeBackendClient();
        },
      });
      await second.hydrate();
      expect(second.getBackendStatus("codex").connected).toBe(true);
      expect(second.getBackendStatus("codex").models[0]?.id).toBe("codex-1");
      second.probeInBackground();
      expect(secondSpawns).toBe(0);

      // Third launch with a different runtimePath invalidates the cached catalog.
      const third = new AgentBackendsManager({
        storagePath,
        findRuntime: (backend) => (backend === "codex" ? "/opt/new/codex" : null),
        createClient: () => new FakeBackendClient(),
      });
      await third.hydrate();
      expect(third.getBackendStatus("codex").connected).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
