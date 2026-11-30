import { parseBoatMachineConfig } from "../../cloud-machines/boat-client";
import { parseSshMachineConfig } from "../../cloud-machines/ssh-config";
import { parseTailscalePeerConfig } from "../../cloud-machines/tailscale";
import { cloudMachineThreadParams } from "../../cloud-machines/thread-routing";
import { applyDesktopTurnPolicy } from "../../roder/desktop-turn-policy";
import { isRecord } from "../app-server-events";
import type { MainServices } from "../services";

export function createEngineRequester(
  services: MainServices,
): (method: string, params: unknown, enrichRoderAgentContext?: boolean) => Promise<unknown> {
  return async function requestEngine(
    method: string,
    params: unknown,
    enrichRoderAgentContext = true,
  ): Promise<unknown> {
    if (method === "turn/start") params = services.getDesktopAgentTools().turnStartParams(params);
    if (method === "thread/start") {
      const input = await cloudMachineThreadParams(
        params,
        (id) => services.cloud.getCloudMachinesService().runnerFor(id),
        async () => {
          const result = (await services.roder.request("runners/list", {})) as { active?: unknown };
          return result.active;
        },
        process.platform,
        async (machineId, runner) => {
          const gateway = services.cloud.getTailscaleRunnerGateway();
          const { baseUrl } = await gateway.start();
          const profile = await services.cloud.getCloudMachinesService().getProfile(machineId);
          const transport = runner.providerId === "ssh" ? "ssh" : runner.providerId === "boat" ? "boat" : "tailscale";
          if (transport === "ssh") {
            parseSshMachineConfig(runner.config);
          } else if (transport === "boat") {
            parseBoatMachineConfig(runner.config ?? {});
          } else {
            parseTailscalePeerConfig(runner.config);
          }
          return {
            providerId: gateway.backingProviderId,
            workspace: runner.workspace,
            config: {
              ...runner.config,
              base_url: baseUrl,
              roder_transport: transport,
              machine_name: profile.name,
            },
            ...(runner.readRoots ? { readRoots: runner.readRoots } : {}),
          };
        },
      );
      const { desktopWorktreePath, ...threadParams } = input;
      if (desktopWorktreePath !== undefined) {
        if (
          input.runner !== undefined ||
          typeof desktopWorktreePath !== "string" ||
          typeof input.workspaceId !== "string" ||
          typeof input.rootId !== "string"
        ) {
          throw new Error("A worktree checkout requires a local workspace folder.");
        }
        return services
          .getDesktopWorktrees()
          .startThread({ workspaceId: input.workspaceId, rootId: input.rootId }, desktopWorktreePath, (root) =>
            services.roder.request(
              method,
              services.getDesktopAgentTools().threadStartParams({
                ...threadParams,
                rootId: root.id,
                cwd: root.path,
              }),
            ),
          );
      }
      const start = () =>
        services.roder.request(method, services.getDesktopAgentTools().threadStartParams(threadParams));
      return input.runner === undefined ? services.getDesktopWorktrees().startInCurrentFolder(start) : start();
    }
    const roderAgentService = services.getActiveRoderAgentService();
    if (
      method === "turn/start" &&
      enrichRoderAgentContext &&
      roderAgentService &&
      params &&
      typeof params === "object"
    ) {
      const roderAgents = roderAgentService;
      params = await roderAgents.turnStartParams(params);
      try {
        const threadId = isRecord(params) ? params.threadId : undefined;
        params = await applyDesktopTurnPolicy(
          (rpcMethod, rpcParams) => services.roder.request(rpcMethod, rpcParams),
          params,
          roderAgents.policyModeForThread(threadId),
          { allowDefaultApprovals: roderAgents.ownsThread(threadId) },
        );
        return await services.roder.request(method, params);
      } catch (error) {
        // The Roder's turn never started, so its next one carries the brief and the board again.
        await roderAgents.turnStartFailed(params).catch(() => {});
        throw error;
      }
    }
    // A Stop from a worker thread's own view is the user's: only they restart it (slice 7 holds).
    if (method === "turn/interrupt" && enrichRoderAgentContext && roderAgentService)
      await roderAgentService.userInterrupted((params as { threadId?: unknown } | null)?.threadId).catch(() => {});
    if (method === "turn/start") {
      params = await applyDesktopTurnPolicy(
        (rpcMethod, rpcParams) => services.roder.request(rpcMethod, rpcParams),
        params,
        roderAgentService?.policyModeForThread((params as { threadId?: unknown } | null)?.threadId),
      );
    }
    return services.roder.request(method, params);
  };
}
