import { app, nativeImage, safeStorage } from "electron";
import { join } from "node:path";
import { machineProfilesChanged } from "../agents/cloud-machine-config";
import { configureDesktopFromTool, desktopConfigInstructions, desktopConfigTool } from "../agents/config-tool";
import { DesktopAgentTools } from "../agents/desktop-agent-tools";
import { IssuesService } from "../issues/service";
import { handleIssueToolCall, issueToolDefinitions } from "../issues/tools";
import { createCodexImageGenerator } from "../roder-agents/codex-image-generator";
import {
  createRoderAgentFromTool,
  listRoderAgentWorkspaces,
  roderAgentCreateTool,
  roderAgentSkillBody,
  roderAgentWorkspacesTool,
} from "../roder-agents/creation-tool";
import { createImageGenerationCredentials } from "../roder-agents/image-credentials";
import { createOpenAiImageGenerator } from "../roder-agents/openai-image-generator";
import {
  createRoderAgentService,
  roderAgentLegacyToolDefinitions,
  roderAgentToolDefinitions,
} from "../roder-agents/service";
import { createRoderAgentSpriteManager, createSpriteImageNormalizer } from "../roder-agents/sprites";
import { roderWorkerThreadStarter } from "../roder-agents/workers";
import type { DesktopWorktrees } from "../worktrees/desktop-worktrees";
import type { Issue, IssueProject } from "../../src/types/issues";
import type { Workspace } from "../../src/types/roder";
import type { AppServerEventLog } from "./app-server-events";

export type AgentServicesDeps = {
  roderRequest: (method: string, params: unknown) => Promise<unknown>;
  requestEngine: (method: string, params: unknown, enrichRoderAgentContext?: boolean) => Promise<unknown>;
  handleRoderRequest: (method: string, params: unknown) => Promise<unknown>;
  getDesktopWorktrees: () => DesktopWorktrees;
  sendToRenderer: (channel: string, payload: unknown) => void;
  eventLog: AppServerEventLog;
};

export type AgentServices = {
  getIssuesService: () => IssuesService;
  getRoderAgentService: () => ReturnType<typeof createRoderAgentService>;
  getActiveRoderAgentService: () => ReturnType<typeof createRoderAgentService> | null;
  getImageCredentials: () => ReturnType<typeof createImageGenerationCredentials>;
  getSpriteManager: () => ReturnType<typeof createRoderAgentSpriteManager>;
  startRoderAgents: () => Promise<void>;
  reportRoderAgentStartupError: () => void;
  getDesktopAgentTools: () => DesktopAgentTools;
  resetForRestart: () => Promise<void>;
  clearStartPromise: () => void;
  stopActiveRoderAgents: () => Promise<void>;
};

export function createAgentServices(deps: AgentServicesDeps): AgentServices {
  const { roderRequest, requestEngine, handleRoderRequest, getDesktopWorktrees, sendToRenderer, eventLog } = deps;

  let issuesService: IssuesService | null = null;
  let roderAgentService: ReturnType<typeof createRoderAgentService> | null = null;
  let spriteManager: ReturnType<typeof createRoderAgentSpriteManager> | null = null;
  let imageCredentials: ReturnType<typeof createImageGenerationCredentials> | null = null;
  let roderAgentStartPromise: Promise<void> | null = null;
  let desktopAgentTools: DesktopAgentTools | null = null;

  async function launchIssue(issue: Issue, project: IssueProject): Promise<{ threadId: string }> {
    // A Roder's project launches through the Roder: a worker thread in its own worktree.
    if (project.roderThreadId) {
      await startRoderAgents();
      const delegated = await getRoderAgentService().launchIssue(project.roderThreadId, issue);
      if (delegated) {
        sendToRenderer("roder:notification", {
          method: "desktop/issues/threadStarted",
          params: { threadId: delegated.threadId },
        });
        return delegated;
      }
    }
    const result = (await roderRequest("workspace/list", {})) as { workspaces: Workspace[] };
    const workspace = result.workspaces.find((entry) => entry.id === project.workspaceId);
    if (!workspace) throw new Error("Link this project to an existing workspace before starting work");
    const created = (await requestEngine("thread/start", {
      workspaceId: workspace.id,
      rootId: workspace.defaultRootId,
      ephemeral: false,
      developerInstructions: `Work on local Roder issue #${issue.number} (${issue.id}) in project ${project.name} (${project.id}). Use issues_read and issues_comment to record progress and blockers, issues_link_pull_request for your pull request, and issues_ask_user when you need a decision. Do not close the issue before verifying the work.`,
    })) as { thread: { id: string } };
    const threadId = created.thread.id;
    await requestEngine("turn/start", {
      threadId,
      input: [{ type: "text", text: `Work on issue #${issue.number}: ${issue.title}\n\n${issue.description}` }],
    });
    sendToRenderer("roder:notification", { method: "desktop/issues/threadStarted", params: { threadId } });
    return { threadId };
  }

  function getIssuesService(): IssuesService {
    issuesService ??= new IssuesService({
      storagePath: join(app.getPath("userData"), "issues", "issues.json"),
      onEvent: (event) => {
        sendToRenderer("roder:notification", event);
        if (roderAgentService)
          void roderAgentService.onNotification(event.method, event.params).catch(() => {
            eventLog.record("error", "desktop/roders", "Could not process an issue event");
          });
      },
      launchIssue,
      // A comment on a Roder's board is an event that wakes the Roder (slice 7).
      onUserComment: (comment) => {
        if (roderAgentService)
          void roderAgentService.onUserComment(comment).catch(() => {
            eventLog.record("error", "desktop/roders", "Could not record a comment for the Roder");
          });
      },
    });
    return issuesService;
  }

  function getImageCredentials(): ReturnType<typeof createImageGenerationCredentials> {
    imageCredentials ??= createImageGenerationCredentials({
      directory: join(app.getPath("userData"), "roders", "credentials"),
      storage: safeStorage,
      onUnavailable: () => {
        eventLog.record(
          "error",
          "media/image/credentials",
          "The saved image API key is unavailable. Codex and inference credentials are unchanged. Unlock OS secure storage or save the image key again before explicitly using the API route.",
        );
        sendToRenderer("roder:notification", {
          method: "desktop/roders/imageCredentialUnavailable",
          params: {},
        });
      },
    });
    return imageCredentials;
  }

  function getSpriteManager(): ReturnType<typeof createRoderAgentSpriteManager> {
    spriteManager ??= createRoderAgentSpriteManager({
      directory: join(app.getPath("userData"), "roders", "sprites"),
      generateCodex: async (prompt) => {
        const generator = createCodexImageGenerator({
          directory: join(app.getPath("userData"), "roders", "image-work"),
        });
        const capability = await generator.probe();
        if (!capability.authenticated) throw Error("Codex sign-in required");
        if (!capability.imageGeneration) throw Error("Codex image generation is unavailable for this account");
        return generator.generate({ prompt });
      },
      generateOpenAi: createOpenAiImageGenerator({
        getApiKey: async () => (await getImageCredentials().load()) ?? process.env.OPENAI_API_KEY ?? null,
      }),
      normalizeImage: createSpriteImageNormalizer(nativeImage),
      notify: () => sendToRenderer("roder:notification", { method: "desktop/roders/changed", params: {} }),
    });
    return spriteManager;
  }

  function getRoderAgentService(): ReturnType<typeof createRoderAgentService> {
    roderAgentService ??= createRoderAgentService({
      directory: join(app.getPath("userData"), "roders"),
      request: (method, params) => requestEngine(method, params, false),
      sprites: getSpriteManager(),
      issues: getIssuesService(),
      startWorker: roderWorkerThreadStarter({
        worktrees: getDesktopWorktrees(),
        request: roderRequest,
        threadStartParams: (params) => getDesktopAgentTools().threadStartParams(params),
      }),
      notify: () => sendToRenderer("roder:notification", { method: "desktop/roders/changed", params: {} }),
    });
    return roderAgentService;
  }

  function startRoderAgents(): Promise<void> {
    roderAgentStartPromise ??= getRoderAgentService().start();
    return roderAgentStartPromise;
  }

  function reportRoderAgentStartupError(): void {
    eventLog.record(
      "error",
      "desktop/roders",
      "Roder startup failed; open Roders for the error. Engine remains available.",
    );
  }

  function getDesktopAgentTools(): DesktopAgentTools {
    desktopAgentTools ??= new DesktopAgentTools(
      [
        ...issueToolDefinitions.map((tool) => ({
          name: tool.name,
          description: tool.description,
          parameters: tool.inputSchema,
          execute: (args: unknown, context: { threadId: string }) =>
            handleIssueToolCall(getIssuesService(), tool.name, args, context),
        })),
        ...roderAgentToolDefinitions.map((tool) => ({
          ...tool,
          execute: async (args: unknown, context: { threadId: string }) => {
            await startRoderAgents();
            return getRoderAgentService().handleTool(tool.name, args, context);
          },
        })),
        ...roderAgentLegacyToolDefinitions.map((tool) => ({
          ...tool,
          advertised: false as const,
          execute: async (args: unknown, context: { threadId: string }) => {
            await startRoderAgents();
            return getRoderAgentService().handleTool(tool.name, args, context);
          },
        })),
        {
          ...roderAgentCreateTool,
          execute: (args: unknown, context: { threadId: string }) =>
            createRoderAgentFromTool(args, context.threadId, handleRoderRequest),
        },
        {
          ...roderAgentWorkspacesTool,
          execute: (args: unknown) => listRoderAgentWorkspaces(args, handleRoderRequest),
        },
        {
          ...desktopConfigTool,
          execute: (args: unknown, context: { threadId: string }) =>
            configureDesktopFromTool(
              args,
              async (method, params) => {
                const result = await handleRoderRequest(method, params);
                if (method === "desktop/cloud-machines/save") {
                  sendToRenderer("roder:notification", { method: machineProfilesChanged, params: {} });
                }
                return result;
              },
              context.threadId,
            ),
        },
      ],
      roderRequest,
      `${desktopConfigInstructions}\n\nDesktop built-in skill ($roder):\n${roderAgentSkillBody}`,
    );
    return desktopAgentTools;
  }

  return {
    getIssuesService,
    getRoderAgentService,
    getActiveRoderAgentService: () => roderAgentService,
    getImageCredentials,
    getSpriteManager,
    startRoderAgents,
    reportRoderAgentStartupError,
    getDesktopAgentTools,
    resetForRestart: async () => {
      await roderAgentService?.stop();
      roderAgentService = null;
      spriteManager = null;
    },
    clearStartPromise: () => {
      roderAgentStartPromise = null;
    },
    stopActiveRoderAgents: async () => {
      await roderAgentService?.stop();
    },
  };
}
