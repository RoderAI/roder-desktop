import { redactSecrets } from "../../app-server-redaction";
import {
  browserProviderFromRequestParams,
  browserToolThreadId,
  callChromeBrowserToolAlias,
  callDesktopBrowserTool,
  desktopBrowserToolName,
  mergeDesktopBrowserSkill,
  mergeDesktopBrowserTools,
  type BrowserToolProvider,
} from "../../browser/browser-tool-proxy";
import { isRemoteWorkspaceId } from "../../cloud-machines/remote-workspace";
import { callExtensionTool, extensionToolName, mergeExtensionTools } from "../../extensions/tool-proxy";
import { mergeRoderAgentSkill, readRoderAgentSkill } from "../../roder-agents/creation-tool";
import { generateSessionTitle } from "../../threads/session-titles";
import type { ThreadHistoryPage } from "../../threads/thread-history";
import type { RoderAgentDetail } from "../../../src/types/roder-agents";
import { isRecord } from "../app-server-events";
import type { MainServices } from "../services";
import type { AppCommand } from "../shortcuts";
import { handleCloudMachineRpc } from "./cloud-machines-rpc";

export type RoderRequestHandlerDeps = {
  services: MainServices;
  requestEngine: (method: string, params: unknown, enrichRoderAgentContext?: boolean) => Promise<unknown>;
  sendAppCommand: (command: AppCommand) => void;
};

type RunnerProviderEntry = {
  provider_id: string;
  capabilities: Record<string, unknown>;
  setup_hint?: string | null;
};

const REMOTE_RUNNER_CAPABILITIES = {
  command_exec: true,
  file_read: true,
  file_write: true,
  port_preview: true,
  cancellation: true,
};

function browserThreadIdFromParams(params: unknown): string | null {
  if (!isRecord(params)) {
    return null;
  }
  const threadId = params.threadId ?? params.thread_id;
  return typeof threadId === "string" && threadId.length > 0 ? threadId : null;
}

export function createRoderRequestHandler(
  deps: RoderRequestHandlerDeps,
): (method: string, params: unknown) => Promise<unknown> {
  const { services, requestEngine, sendAppCommand } = deps;
  const browserProviderByThread = new Map<string, BrowserToolProvider>();
  let sessionBrowserProvider: BrowserToolProvider = "builtIn";

  function browserProviderForParams(params: unknown): BrowserToolProvider {
    const threadId = browserToolThreadId(params);
    return (threadId ? browserProviderByThread.get(threadId) : null) ?? sessionBrowserProvider;
  }

  function rememberStartedThreadBrowserProvider(
    result: unknown,
    requestedBrowserProvider: BrowserToolProvider | null,
  ): void {
    if (!requestedBrowserProvider || !isRecord(result) || !isRecord(result.thread)) {
      return;
    }
    const threadId = result.thread.id;
    if (typeof threadId === "string" && threadId.length > 0) {
      browserProviderByThread.set(threadId, requestedBrowserProvider);
    }
  }

  return async function handleRoderRequest(method: string, params: unknown): Promise<unknown> {
    if (method === "desktop/thread/title/generate") {
      return generateSessionTitle((taskMethod, taskParams) => services.roder.request(taskMethod, taskParams), params);
    }
    const backends = services.getAgentBackends();
    await backends.hydrate();
    if (method === "desktop/thread/history/index" || method === "desktop/thread/history/range") {
      const input = params as Record<string, unknown> | null;
      if (!input || typeof input.threadId !== "string" || !input.threadId) throw new Error("A thread ID is required");
      if (input.before !== null && typeof input.before !== "string") throw new Error("Invalid history boundary");
      const boundary = { threadId: input.threadId, before: input.before as string | null };
      if (method === "desktop/thread/history/index") return services.threadHistoryIndex.index(boundary);
      if (
        ![input.start, input.end, input.olderCount].every(
          (value) => typeof value === "number" && Number.isSafeInteger(value),
        )
      )
        throw new Error("Invalid history range");
      return services.threadHistoryIndex.read({
        ...boundary,
        start: input.start as number,
        end: input.end as number,
        olderCount: input.olderCount as number,
      });
    }
    if (method === "thread/history/read") {
      const input = params as { threadId?: unknown; before?: unknown; limit?: unknown; maxBytes?: unknown } | null;
      if (!input || typeof input.threadId !== "string" || !input.threadId) throw new Error("A thread ID is required");
      if (input.before !== undefined && typeof input.before !== "string") throw new Error("Invalid history cursor");
      if (input.limit !== undefined && typeof input.limit !== "number") throw new Error("Invalid history page size");
      if (input.maxBytes !== undefined && typeof input.maxBytes !== "number")
        throw new Error("Invalid history byte budget");
      const threadBackend = backends.backendForThread(input.threadId);
      const page = threadBackend
        ? ((await backends.handleRequest(threadBackend, "thread/history/read", input)) as ThreadHistoryPage)
        : await services.threadHistory.read({
            threadId: input.threadId,
            before: input.before as string | undefined,
            limit: input.limit as number | undefined,
            maxBytes: input.maxBytes as number | undefined,
          });
      services.cloud.getRemoteWorkspaceService().observeResponse(method, page);
      services.eventLog.record("response", method, {
        threadId: input.threadId,
        itemCount: page.thread?.turns?.reduce((count, turn) => count + turn.items.length, 0) ?? 0,
        hasMore: page.hasMore,
      });
      return page;
    }
    // Config and credentials may contain secrets even when validation later rejects them.
    const redactRequestPayload =
      method === "desktop/cloud-machines/save" ||
      method.startsWith("desktop/cloud-machines/credentials/") ||
      method.startsWith("desktop/cloud-machines/tailscale/") ||
      method.startsWith("desktop/cloud-machines/boat/");
    services.eventLog.record("request", method, redactRequestPayload ? "[redacted]" : redactSecrets(params ?? {}));

    // Route remote workspace requests through the tunneled remote-roder app-server inside the sandbox.
    if (
      isRecord(params) &&
      isRemoteWorkspaceId(params.workspaceId) &&
      (method.startsWith("workspace/files/") ||
        method.startsWith("vcs/changes/") ||
        method.startsWith("design/") ||
        method === "skills/list")
    ) {
      const remoteService = services.cloud.getRemoteWorkspaceService();
      try {
        const result = await remoteService.proxyRequest(method, params);
        services.eventLog.record("response", method, { remote: true, workspaceId: params.workspaceId });
        return result;
      } catch (error) {
        services.eventLog.record("error", method, (error as Error).message);
        throw error;
      }
    }

    if (method.startsWith("desktop/cloud-machines/")) {
      return handleCloudMachineRpc(services, method, params);
    }
    if (method.startsWith("desktop/issues/") || method.startsWith("desktop/projects/")) {
      return services.getIssuesService().request(method, params ?? {}, { type: "user" });
    }
    if (method.startsWith("desktop/roders/")) {
      await services.startRoderAgents();
      const result = await services.getRoderAgentService().handleRequest(method, params ?? {});
      if (method === "desktop/roders/create" || method === "desktop/roders/promote") {
        const roderAgent = result as RoderAgentDetail;
        await services.getIssuesService().request(
          "desktop/projects/ensureWorkspace",
          {
            workspaceId: roderAgent.workspaceId,
            name: roderAgent.name,
            description: roderAgent.mission,
            roderThreadId: roderAgent.threadId,
          },
          { type: "user" },
        );
      }
      return result;
    }
    const requestedBrowserProvider = browserProviderFromRequestParams(params);
    if (requestedBrowserProvider) {
      sessionBrowserProvider = requestedBrowserProvider;
      const threadId = browserThreadIdFromParams(params);
      if (threadId) {
        browserProviderByThread.set(threadId, requestedBrowserProvider);
      }
    }
    if (method === "tools/list") {
      try {
        const baseTools = await services.roder.request(method, params);
        const result = mergeDesktopBrowserTools(
          mergeExtensionTools(baseTools, await services.getExtensionCatalog().list()),
        );
        services.eventLog.record("response", method, result);
        return result;
      } catch (error) {
        services.eventLog.record("error", method, (error as Error).message);
        throw error;
      }
    }
    if (method === "tools/call") {
      const browserToolName = desktopBrowserToolName(params);
      if (browserToolName) {
        const provider = browserProviderForParams(params);
        if (provider === "builtIn") {
          sendAppCommand("openBrowser");
        }
        const result =
          provider === "chrome"
            ? await callChromeBrowserToolAlias(
                (nextMethod, nextParams) => services.roder.request(nextMethod, nextParams),
                browserToolName,
                params,
              )
            : await callDesktopBrowserTool(services.browser, browserToolName, params);
        services.eventLog.record(result.is_error ? "error" : "response", method, result);
        return result;
      }
      const catalog = await services.getExtensionCatalog().list();
      const toolName = extensionToolName(params, catalog);
      if (toolName) {
        const result = await callExtensionTool(services.getExtensionHost(), toolName, params);
        services.eventLog.record(result.is_error ? "error" : "response", method, result);
        return result;
      }
    }
    if (method === "skills/read") {
      const skill = readRoderAgentSkill(params);
      if (skill) return skill;
    }
    if (method === "skills/list") {
      try {
        const baseSkills = await services.roder.request(method, params);
        const result = mergeRoderAgentSkill(mergeDesktopBrowserSkill(baseSkills));
        services.eventLog.record("response", method, result);
        return result;
      } catch (error) {
        services.eventLog.record("error", method, (error as Error).message);
        throw error;
      }
    }
    if (method === "runners/list") {
      try {
        const base = (await requestEngine(method, params)) as {
          providers?: RunnerProviderEntry[];
          [key: string]: unknown;
        };
        const existingProviders = Array.isArray(base?.providers) ? base.providers : [];
        const extraProviders: RunnerProviderEntry[] = [];
        if (process.platform !== "win32") {
          for (const providerId of ["boat", "ssh", "tailscale"] as const) {
            if (!existingProviders.some((provider) => provider.provider_id === providerId)) {
              extraProviders.push({
                provider_id: providerId,
                capabilities: { ...REMOTE_RUNNER_CAPABILITIES },
                setup_hint: null,
              });
            }
          }
        }
        const providers = [...existingProviders, ...extraProviders];
        const result = { ...base, providers };
        services.eventLog.record("response", method, result);
        return result;
      } catch (error) {
        services.eventLog.record("error", method, (error as Error).message);
        throw error;
      }
    }
    try {
      const requestedExternalBackend = backends.externalBackendForRequest(method, params);
      if (requestedExternalBackend) {
        let result: unknown;
        if (method === "thread/start" && isRecord(params) && params.desktopWorktreePath !== undefined) {
          const { desktopWorktreePath, ...threadParams } = params;
          if (
            params.desktopCloudMachineId !== undefined ||
            params.cloudMachineId !== undefined ||
            params.runner !== undefined ||
            typeof desktopWorktreePath !== "string" ||
            typeof params.workspaceId !== "string" ||
            typeof params.rootId !== "string"
          ) {
            throw new Error("A worktree checkout requires a local workspace folder.");
          }
          result = await services
            .getDesktopWorktrees()
            .startThread({ workspaceId: params.workspaceId, rootId: params.rootId }, desktopWorktreePath, (root) =>
              backends.handleRequest(requestedExternalBackend, "thread/start", {
                ...threadParams,
                rootId: root.id,
                cwd: root.path,
              }),
            );
        } else if (method === "thread/start") {
          const start = () => backends.handleRequest(requestedExternalBackend, "thread/start", params);
          result =
            isRecord(params) && params.runner === undefined
              ? await services.getDesktopWorktrees().startInCurrentFolder(start)
              : await start();
        } else {
          result = await backends.handleRequest(requestedExternalBackend, method, params);
        }
        services.eventLog.record("response", method, result);
        return result;
      }

      const targetThreadId = browserThreadIdFromParams(params);
      const owningExternalBackend = backends.backendForThread(targetThreadId);
      if (
        owningExternalBackend &&
        (method === "thread/read" ||
          method === "thread/resume" ||
          method === "thread/unload" ||
          method.startsWith("thread/terminal/") ||
          method === "turn/start" ||
          method === "turn/steer" ||
          method === "turn/interrupt" ||
          method === "thread/archive" ||
          method === "thread/set_mode" ||
          method === "thread/goal/get" ||
          method === "turn/subagentTraces/list" ||
          method === "hunk/list" ||
          method === "workspace/changes/list")
      ) {
        const result = await backends.handleRequest(owningExternalBackend, method, params);
        services.eventLog.record("response", method, result);
        return result;
      }

      if (method === "thread/resolve_approval" && isRecord(params) && typeof params.approvalId === "string") {
        const approvalBackend = backends.backendForApproval(params.approvalId);
        if (approvalBackend) {
          const result = await backends.handleRequest(approvalBackend, method, params);
          services.eventLog.record("response", method, result);
          return result;
        }
      }

      if (method === "thread/resolve_user_input" && isRecord(params) && typeof params.requestId === "string") {
        const userInputBackend = backends.backendForUserInput(params.requestId);
        if (userInputBackend) {
          const result = await backends.handleRequest(userInputBackend, method, params);
          services.eventLog.record("response", method, result);
          return result;
        }
      }

      let engineParams = params;
      if (isRecord(params) && "agentBackend" in params) {
        const { agentBackend: _ignoredBackend, ...rest } = params;
        engineParams = rest;
      }
      if (
        (method === "model/select" || method === "providers/select") &&
        owningExternalBackend &&
        isRecord(engineParams)
      ) {
        const { threadId: _ignoredThreadId, thread_id: _ignoredSnakeThreadId, ...rest } = engineParams;
        engineParams = rest;
      }

      let result = await requestEngine(method, engineParams);
      if (method === "providers/list" && isRecord(result)) {
        result = backends.mergeProvidersList(result);
      } else if (method === "model/list" && isRecord(result)) {
        result = backends.mergeModelsList(result);
      } else if (method === "thread/list" && isRecord(result)) {
        await backends.discoverPiThreads(params);
        result = backends.mergeThreadList(result, params);
      }
      services.cloud.getRemoteWorkspaceService().observeResponse(method, result);
      if (method === "thread/start") {
        rememberStartedThreadBrowserProvider(result, requestedBrowserProvider);
      }
      services.eventLog.record("response", method, result);
      return result;
    } catch (error) {
      services.eventLog.record("error", method, (error as Error).message);
      throw error;
    }
  };
}
