import { nullable, toolArguments } from "../tool-arguments";

export const roderAgentCreateTool = {
  name: "roder_create",
  description:
    "Create a paused Roder for a workspace. Use only when the user asks to create one. Omit workspace selectors (or send null) to use the calling thread's workspace, or pass workspaceName for an existing workspace by name. Does not enable scheduled or proactive runs.",
  parameters: {
    type: "object",
    properties: {
      name: { type: "string", description: "Display name", maxLength: 120 },
      mission: { type: "string", description: "Long-lived mission", maxLength: 16000 },
      workspaceId: nullable({ type: "string" }, "Existing workspace ID; null or omitted: this thread's workspace"),
      workspaceName: nullable(
        { type: "string" },
        "Existing workspace name, resolved without guessing; do not combine with workspaceId. null or omitted: none",
      ),
      modelProvider: nullable({ type: "string" }, "null or omitted: the default model"),
      model: nullable({ type: "string" }, "null or omitted: the default model"),
      reasoning: nullable({ type: "string" }, "null or omitted: the model's default"),
    },
    required: ["name", "mission"],
    additionalProperties: false,
  },
};

export const roderAgentWorkspacesTool = {
  name: "roder_workspaces",
  description:
    "List existing desktop workspaces and their IDs to choose where to create a Roder. These are not issue projects.",
  parameters: { type: "object", properties: {}, additionalProperties: false },
};

export async function listRoderAgentWorkspaces(
  args: unknown,
  request: (method: string, params: unknown) => Promise<unknown>,
): Promise<unknown> {
  // Some providers send null, or an object of nulls, for a tool without arguments.
  const input = args === null || args === undefined ? {} : args;
  if (typeof input !== "object" || Array.isArray(input) || Object.values(input).some((v) => v !== null))
    throw new Error("roder_workspaces takes no arguments: send an empty object {}");
  return request("workspace/list", {});
}

export async function createRoderAgentFromTool(
  args: unknown,
  threadId: string,
  request: (method: string, params: unknown) => Promise<unknown>,
): Promise<unknown> {
  if (!args || typeof args !== "object" || Array.isArray(args))
    throw new Error("Expected an object: send {name, mission} and any optional fields");
  // null and empty optional fields are dropped (electron/tool-arguments.ts).
  const input = toolArguments(roderAgentCreateTool.parameters, args);
  const allowed = new Set(Object.keys(roderAgentCreateTool.parameters.properties));
  const unknown = Object.keys(input).find((key) => !allowed.has(key));
  if (unknown) throw new Error(`Unexpected Roder argument ${unknown}; roder_create takes ${[...allowed].join(", ")}`);
  for (const [key, maximum] of Object.entries({
    name: 120,
    mission: 16000,
    workspaceId: 500,
    workspaceName: 500,
    modelProvider: 500,
    model: 500,
    reasoning: 100,
  })) {
    const value = input[key];
    if (value === undefined && key !== "name" && key !== "mission") continue;
    if (typeof value !== "string" || !value.trim() || value.length > maximum)
      throw new Error(`Invalid Roder ${key}: send non-empty text of at most ${maximum} characters`);
  }
  if (!!input.model !== !!input.modelProvider) throw new Error("Choose both model and model provider");
  if (input.workspaceId && input.workspaceName) throw new Error("Choose either workspaceId or workspaceName");
  let workspaceId = input.workspaceId;
  if (input.workspaceName) {
    const result = await request("workspace/list", {});
    const workspaces = (result as { workspaces?: { id: string; name: string }[] } | null)?.workspaces ?? [];
    const matches = workspaces.filter((workspace) => workspace.name === String(input.workspaceName).trim());
    if (matches.length !== 1)
      throw new Error(
        matches.length
          ? "Multiple workspaces have that name; use roder_workspaces and select a workspaceId"
          : "Workspace not found; use roder_workspaces to list existing workspace names and IDs",
      );
    workspaceId = matches[0].id;
  }
  if (workspaceId === undefined) {
    const result = await request("thread/read", { threadId, includeTurns: false });
    const thread = (result as { thread?: { workspaceId?: unknown } } | null)?.thread;
    workspaceId = thread?.workspaceId;
    if (typeof workspaceId !== "string" || !workspaceId) {
      throw new Error(
        "This thread has no workspace; use roder_workspaces to select an existing workspaceId or workspaceName",
      );
    }
  }
  const { workspaceName: _workspaceName, ...creation } = input;
  return request("desktop/roders/create", { ...creation, workspaceId });
}

export const roderAgentSkillBody = `# Roder

A Roder is a long-lived coordinator for one project workspace in Roder
Desktop. It keeps one thread, versioned files (\`INSTRUCTIONS.md\`, the user's
\`AGENTS.md\`, \`NOTES.md\`, \`WORKERS.md\`, \`DIGEST.md\`) and the project's issue
board. It delegates repository work to worker threads, each in its own git
worktree, reads their reports, and asks the user on an issue when only they
can decide; the user's answer goes straight back to the thread that asked. It
never edits code or merges by itself.

Use this skill when the user asks for a Roder or a long-lived project
assistant, or invokes \`$roder\`. It ships with Roder Desktop and works in any
workspace.

## Create one

- Ask only for what is missing: a display name and a long-lived mission. Reuse
  details already given; don't send the user to the UI.
- Call \`roder_create\` with \`name\` and \`mission\`. It uses this thread's
  workspace by default. If the user names another workspace, pass
  \`workspaceName\` (or \`workspaceId\`, never both); \`roder_workspaces\` lists
  them. \`projects_list\` lists issue projects, not workspaces. If a name is
  ambiguous, ask the user to choose; never guess or create a workspace.
- Pass \`modelProvider\` and \`model\` together (and \`reasoning\`) only when the
  user asked for them. Omit unused optional fields.
- If this thread has no \`roder_create\` tool, it is older than the tool: ask the
  user to start a new chat. Don't invent a fallback.

## After creating it

- New Roders start paused. Creating one does not allow you to enable proactive
  work, schedule wakes, change budgets or start a run; only the user does that,
  in the app, and proactive work needs the desktop running.
- Report the returned Roder ID, workspace ID, thread ID and paused status, only
  after the tool returns. Keep any error the tool gives.
- A mission that spans several repositories doesn't set up access to them; say
  what still needs to be set up.`;

export const roderAgentSkill = {
  id: "builtin:roder",
  name: "roder",
  canonicalPath: "roder-builtin://roder/SKILL.md",
  source: "builtIn" as const,
  exposure: "direct_only" as const,
  activation: "enabled" as const,
  experimental: false,
  diagnostics: [],
  shortDescription: "Create a desktop Roder",
  description:
    "Use when the user asks to create a Roder, or invokes $roder. Create it with roder_create; new agents start paused.",
  agentMetadata: {
    raw: {
      instructions: [roderAgentSkillBody],
    },
  },
};

export function readRoderAgentSkill(
  params: unknown,
): { skill: { descriptor: typeof roderAgentSkill; body: string } } | undefined {
  const selector = (params as { selector?: { name?: { name?: unknown }; path?: { path?: unknown } } } | null)?.selector;
  if (selector?.name?.name !== roderAgentSkill.name && selector?.path?.path !== roderAgentSkill.canonicalPath)
    return undefined;
  return { skill: { descriptor: roderAgentSkill, body: roderAgentSkillBody } };
}

export function mergeRoderAgentSkill(baseResult: unknown): { skills: unknown[]; diagnostics: unknown[] } {
  const base = baseResult as { skills?: unknown[]; diagnostics?: unknown[] } | null;
  const skills = Array.isArray(base?.skills) ? base.skills : [];
  return {
    ...(base && typeof base === "object" ? base : {}),
    skills: [
      ...skills.filter(
        (skill) => !skill || typeof skill !== "object" || (skill as { name?: unknown }).name !== roderAgentSkill.name,
      ),
      roderAgentSkill,
    ],
    diagnostics: Array.isArray(base?.diagnostics) ? base.diagnostics : [],
  };
}
