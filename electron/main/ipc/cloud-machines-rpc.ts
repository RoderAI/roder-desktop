import { homedir } from "node:os";
import { detectBlaxelCli, readBlaxelCliCredentials } from "../../cloud-machines/blaxel-cli";
import { parseBoatMachineConfig, type BoatSandboxSize } from "../../cloud-machines/boat-client";
import { fetchBoatUserProfile, revokeBoatToken } from "../../cloud-machines/boat-oauth";
import { detectLocalSshEnvironment, parseSshMachineConfig } from "../../cloud-machines/ssh-config";
import {
  detectLocalTailscale,
  parseTailscalePeerConfig,
  requestTailscaleOAuthToken,
} from "../../cloud-machines/tailscale";
import { isRecord } from "../app-server-events";
import type { MainServices } from "../services";

export async function handleCloudMachineRpc(services: MainServices, method: string, params: unknown): Promise<unknown> {
  const service = services.cloud.getCloudMachinesService();
  const credentials = services.cloud.getCloudCredentialsService();
  const blaxel = services.cloud.getBlaxelClient();
  const remoteService = services.cloud.getRemoteWorkspaceService();
  const input = params && typeof params === "object" ? (params as Record<string, unknown>) : {};

  if (method === "desktop/cloud-machines/list") return service.list();
  if (method === "desktop/cloud-machines/get" && typeof input.id === "string") {
    return { machine: await service.getProfile(input.id) };
  }
  if (method === "desktop/cloud-machines/save") {
    if (input.providerId === "tailscale" || input.providerId === "ssh" || input.providerId === "boat") {
      if (process.platform === "win32") {
        throw new Error("Remote Boat, SSH, and Tailscale machines are not supported on Windows yet.");
      }
      if (!isRecord(input.config)) {
        throw new Error("Machine configuration must be a JSON object.");
      }
      if (input.providerId === "ssh") {
        parseSshMachineConfig(input.config);
      } else if (input.providerId === "boat") {
        parseBoatMachineConfig(input.config);
      } else {
        parseTailscalePeerConfig(input.config);
      }
      return service.save(input);
    }
    const runners = (await services.roder.request("runners/list", {})) as { providers: { provider_id: string }[] };
    if (!runners.providers.some((provider) => provider.provider_id === input.providerId)) {
      throw new Error("This runner provider is not installed in the embedded Roder harness.");
    }
    return service.save(input);
  }
  if (method === "desktop/cloud-machines/remove" && typeof input.id === "string") return service.remove(input.id);
  if (method === "desktop/cloud-machines/test") {
    if (typeof input.id === "string" && input.id) {
      const runner = await service.runnerFor(input.id);
      return remoteService.testProfile(runner);
    }
    if (typeof input.providerId === "string" && typeof input.workspace === "string" && isRecord(input.config)) {
      return remoteService.testProfile({
        providerId: input.providerId,
        workspace: input.workspace,
        config: input.config,
      });
    }
    throw new Error("Invalid cloud machine test request.");
  }
  if (method === "desktop/cloud-machines/credentials/status") {
    const [{ statuses }, blaxelCli, boatCredentials, tailscaleCredentials, localTailscale, localSsh] =
      await Promise.all([
        credentials.listStatuses(process.env),
        detectBlaxelCli({ env: process.env, platform: process.platform, homeDir: homedir() }),
        credentials.getBoatStatus(process.env),
        credentials.getTailscaleStatus(process.env),
        detectLocalTailscale({ env: process.env, platform: process.platform }),
        detectLocalSshEnvironment({ env: process.env, platform: process.platform, homeDir: homedir() }),
      ]);
    return {
      statuses,
      blaxelCli,
      boatCredentials,
      boatAuthState: services.cloud.getBoatOAuthController().getState(),
      tailscaleCredentials,
      localTailscale,
      localSsh,
    };
  }
  if (method === "desktop/cloud-machines/boat/status") {
    const boatCredentials = await credentials.getBoatStatus(process.env);
    return {
      credentials: boatCredentials,
      authState: services.cloud.getBoatOAuthController().getState(),
    };
  }
  if (method === "desktop/cloud-machines/boat/startOAuth") {
    return { authState: await services.cloud.getBoatOAuthController().start() };
  }
  if (method === "desktop/cloud-machines/boat/cancelOAuth") {
    return { authState: await services.cloud.getBoatOAuthController().cancel() };
  }
  if (method === "desktop/cloud-machines/boat/saveApiKey") {
    const apiKey = typeof input.apiKey === "string" ? input.apiKey.trim() : "";
    if (!apiKey) throw new Error("Enter a Boat API key.");
    const user = await fetchBoatUserProfile({ accessToken: apiKey });
    const status = await credentials.saveBoatApiKey({
      apiKey,
      userLogin: user.login,
      userDisplayName: user.displayName,
      userEmail: user.email,
    });
    services.cloud.clearBoatCache();
    return { status };
  }
  if (method === "desktop/cloud-machines/boat/sandboxes") {
    const boatStatus = await credentials.getBoatStatus(process.env);
    if (!boatStatus.configured) {
      return { sandboxes: [] };
    }
    return { sandboxes: await services.cloud.getBoatClient().listSandboxes() };
  }
  if (method === "desktop/cloud-machines/boat/createSandbox") {
    const boatStatus = await credentials.getBoatStatus(process.env);
    if (!boatStatus.configured) {
      throw new Error("Sign in with Boat in Settings > Cloud Machines before creating a sandbox.");
    }
    const size =
      input.type === "small" || input.type === "default" || input.type === "large" || input.type === "xlarge"
        ? (input.type as BoatSandboxSize)
        : "default";
    const sandbox = await services.cloud.getBoatClient().createSandbox({
      name: typeof input.name === "string" ? input.name : undefined,
      type: size,
      environment: typeof input.environment === "string" ? input.environment : undefined,
      workingDir: typeof input.workingDir === "string" ? input.workingDir : "/home/user",
    });
    return { sandbox };
  }
  if (method === "desktop/cloud-machines/boat/stopSandbox" && typeof input.sandboxId === "string") {
    await services.cloud.getBoatClient().stopSandbox(input.sandboxId);
    return { stopped: true };
  }
  if (method === "desktop/cloud-machines/boat/resumeSandbox" && typeof input.sandboxId === "string") {
    const sandbox = await services.cloud.getBoatClient().resumeSandbox(input.sandboxId);
    return { sandbox };
  }
  if (method === "desktop/cloud-machines/ssh/status") {
    const local = await detectLocalSshEnvironment({
      env: process.env,
      platform: process.platform,
      homeDir: homedir(),
    });
    return { local };
  }
  if (method === "desktop/cloud-machines/tailscale/status") {
    const [local, tailscaleCredentials] = await Promise.all([
      detectLocalTailscale({ env: process.env, platform: process.platform }),
      credentials.getTailscaleStatus(process.env),
    ]);
    return { local, credentials: tailscaleCredentials };
  }
  if (method === "desktop/cloud-machines/credentials/saveTailscaleAuthKey") {
    const authKey = typeof input.authKey === "string" ? input.authKey.trim() : "";
    const preferForSandboxes = input.preferForSandboxes !== false;
    const status = await credentials.saveTailscaleAuthKey({ authKey, preferForSandboxes });
    return { status };
  }
  if (method === "desktop/cloud-machines/credentials/saveTailscaleOAuth") {
    const oauthClientId = typeof input.oauthClientId === "string" ? input.oauthClientId.trim() : "";
    const oauthClientSecret = typeof input.oauthClientSecret === "string" ? input.oauthClientSecret.trim() : "";
    const tags =
      Array.isArray(input.tags) || typeof input.tags === "string" ? (input.tags as string[] | string) : undefined;
    const tailnet = typeof input.tailnet === "string" ? input.tailnet.trim() : undefined;
    const preferForSandboxes = input.preferForSandboxes !== false;
    // Verify OAuth client credentials with Tailscale before saving.
    await requestTailscaleOAuthToken({ oauthClientId, oauthClientSecret });
    const status = await credentials.saveTailscaleOAuth({
      oauthClientId,
      oauthClientSecret,
      tags,
      tailnet,
      preferForSandboxes,
    });
    return { status };
  }
  if (method === "desktop/cloud-machines/credentials/setTailscaleSandboxPreference") {
    const preferForSandboxes = Boolean(input.preferForSandboxes);
    const status = await credentials.setTailscalePreferForSandboxes(preferForSandboxes);
    return { status };
  }
  if (method === "desktop/cloud-machines/credentials/saveBlaxel") {
    const apiKey = typeof input.apiKey === "string" ? input.apiKey.trim() : "";
    if (!apiKey) throw new Error("Enter a Blaxel API key.");
    const requestedWorkspace = typeof input.workspace === "string" ? input.workspace.trim() : "";
    const workspaces = await blaxel.listWorkspaces(apiKey);
    const workspace = requestedWorkspace || workspaces[0]?.name || "";
    if (!workspace) {
      throw new Error("Enter a Blaxel workspace name or use a key with workspace access.");
    }
    const status = await credentials.saveBlaxel({ apiKey, workspace, source: "manual" });
    await services.restartRoderEngine();
    return { status, workspaces };
  }
  if (method === "desktop/cloud-machines/credentials/importBlaxelCli") {
    const requestedWorkspace = typeof input.workspace === "string" ? input.workspace.trim() : undefined;
    const imported = await readBlaxelCliCredentials(requestedWorkspace, {
      env: process.env,
      platform: process.platform,
      homeDir: homedir(),
    });
    if (!imported?.apiKey) {
      throw new Error("No authenticated Blaxel CLI credentials found. Run `bl login` or paste an API key.");
    }
    const workspaces = await blaxel.listWorkspaces(imported.apiKey).catch(() => []);
    const workspace = requestedWorkspace || imported.workspace || workspaces[0]?.name || "";
    if (!workspace) {
      throw new Error("Blaxel CLI is authenticated but no workspace was found.");
    }
    const status = await credentials.saveBlaxel({ apiKey: imported.apiKey, workspace, source: "blaxel-cli" });
    await services.restartRoderEngine();
    return { status, workspaces };
  }
  if (method === "desktop/cloud-machines/credentials/saveProviderToken") {
    const providerId = typeof input.providerId === "string" ? input.providerId : "";
    const token = typeof input.token === "string" ? input.token : "";
    const status = await credentials.saveProviderToken(providerId, token);
    await services.restartRoderEngine();
    return { status };
  }
  if (method === "desktop/cloud-machines/credentials/clear" && typeof input.providerId === "string") {
    if (input.providerId === "boat") {
      await services.cloud.getBoatOAuthController().cancel();
      const refreshToken = await credentials.getBoatRefreshToken();
      if (refreshToken) {
        await revokeBoatToken({ token: refreshToken });
      }
      services.cloud.clearBoatCache();
      services.cloud.closeRemoteWorkspaces();
    }
    const result = await credentials.clearProvider(input.providerId);
    if (input.providerId === "tailscale" || input.providerId === "boat") {
      services.cloud.closeRemoteWorkspaces();
    } else {
      await services.restartRoderEngine();
    }
    return result;
  }
  if (method === "desktop/cloud-machines/blaxel/workspaces") {
    const auth = await credentials.resolveBlaxelAuth(undefined, process.env);
    if (!auth?.apiKey) return { workspaces: [] };
    return { workspaces: await blaxel.listWorkspaces(auth.apiKey) };
  }
  if (method === "desktop/cloud-machines/blaxel/sandboxes") {
    const requestedWorkspace = typeof input.workspace === "string" ? input.workspace.trim() : undefined;
    const auth = await credentials.resolveBlaxelAuth(requestedWorkspace, process.env);
    if (!auth?.apiKey || !auth.workspace) {
      return { sandboxes: [], workspace: auth?.workspace ?? null };
    }
    return { sandboxes: await blaxel.listSandboxes(auth), workspace: auth.workspace };
  }
  if (method === "desktop/cloud-machines/blaxel/createSandbox") {
    const requestedWorkspace = typeof input.workspace === "string" ? input.workspace.trim() : undefined;
    const auth = await credentials.resolveBlaxelAuth(requestedWorkspace, process.env);
    if (!auth?.apiKey || !auth.workspace) {
      throw new Error("Connect Blaxel in Settings > Cloud Machines before creating a sandbox.");
    }
    const sandbox = await blaxel.createSandbox(auth, {
      name: typeof input.name === "string" ? input.name : "",
      image: typeof input.image === "string" ? input.image : undefined,
      memory: typeof input.memory === "number" ? input.memory : undefined,
      region: typeof input.region === "string" ? input.region : undefined,
      workingDir: typeof input.workingDir === "string" ? input.workingDir : "/workspace",
    });
    return { sandbox };
  }
  if (method === "desktop/cloud-machines/remote/status" && typeof input.workspaceId === "string") {
    return { status: await remoteService.getStatus(input.workspaceId) };
  }
  if (method === "desktop/cloud-machines/remote/wake" && typeof input.workspaceId === "string") {
    return { status: await remoteService.wake(input.workspaceId) };
  }
  if (method === "desktop/cloud-machines/remote/stop" && typeof input.workspaceId === "string") {
    return { status: await remoteService.stopBoatSandbox(input.workspaceId) };
  }
  if (method === "desktop/cloud-machines/remote/setupTailscale" && typeof input.workspaceId === "string") {
    return { status: await remoteService.setupTailscaleTunnel(input.workspaceId) };
  }
  if (
    method === "desktop/cloud-machines/remote/previewPort" &&
    typeof input.workspaceId === "string" &&
    typeof input.port === "number"
  ) {
    return remoteService.openPreviewPort(input.workspaceId, input.port);
  }
  throw new Error("Invalid cloud machine request.");
}
