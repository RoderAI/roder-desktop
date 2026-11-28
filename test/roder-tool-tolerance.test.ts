// ZAP-17: models that call tools the OpenAI way send every optional field,
// filled with null or a default ("", 0, false). Every Roder and issue tool
// must read those as "not given". A GPT-6.2 Astra Roder looped forever on
// "Guides have no versions" because it always sent `version`.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";
import { IssuesService } from "../electron/issues/service";
import { handleIssueToolCall, issueToolDefinitions } from "../electron/issues/tools";
import { roderActions } from "../electron/roder-agents/actions";
import {
  createRoderAgentFromTool,
  listRoderAgentWorkspaces,
  roderAgentCreateTool,
} from "../electron/roder-agents/creation-tool";
import { roderGuideFile } from "../electron/roder-agents/guide";
import type { StartWorkerThread } from "../electron/roder-agents/workers";
import { createRoderAgentService, roderAgentToolDefinitions } from "../electron/roder-agents/service";
import { clearable, nullable, toolArguments } from "../electron/tool-arguments";
import type { Issue, IssueProject } from "../src/types/issues";
import type { RoderAgentDetail, RoderWorker } from "../src/types/roder-agents";

const directories: string[] = [];
afterEach(async () => {
  for (const path of directories.splice(0)) await rm(path, { recursive: true, force: true });
});

type Result = { revision: number; action: string; summary: string; issue?: Issue; worker?: RoderWorker };

/** A Roder with a board and a fake worker starter, as the desktop sets one up. */
async function setup() {
  const directory = await mkdtemp(join(tmpdir(), "roder-tolerance-"));
  directories.push(directory);
  let threads = 0;
  const request = vi.fn<(method: string, params: unknown) => Promise<unknown>>(async (method, params) => {
    if (method === "thread/start") return { thread: { id: `thread-${++threads}` } };
    if (method === "thread/read")
      return { thread: { id: (params as { threadId: string }).threadId, status: { type: "idle" }, turns: [] } };
    if (method === "turn/start") return { turnId: "turn-1" };
    return {};
  });
  const startWorker = vi.fn<StartWorkerThread>(async (spec) => ({
    threadId: `worker-${++threads}`,
    worktreePath: `/tmp/worker-${threads}`,
    branch: spec.branch,
    base: spec.base ?? "origin/main",
  }));
  const issues = new IssuesService({ storagePath: join(directory, "issues.json") });
  const roders = createRoderAgentService({ directory: join(directory, "roders"), request, issues, startWorker });
  await roders.start();
  const roder = (await roders.handleRequest("desktop/roders/create", {
    name: "Release",
    mission: "Ship releases",
    workspaceId: "ws",
  })) as RoderAgentDetail;
  await issues.request(
    "desktop/projects/ensureWorkspace",
    { workspaceId: "ws", name: "Release", roderThreadId: roder.threadId },
    { type: "user" },
  );
  const thread = { threadId: roder.threadId };
  const tool = (name: string, args: unknown, context = thread) => roders.handleTool(name, args, context);
  /** roder_command with expectedRevision null, as strict tool calling sends it. */
  const command = (action: unknown, context = thread) =>
    tool(
      "roder_command",
      { commandId: randomUUID(), roderId: roder.id, expectedRevision: null, action },
      context,
    ) as Promise<Result>;
  return { roders, roder, issues, tool, command, startWorker, request };
}

/** Every optional field of an action, filled with null. */
function nullFilled(type: string, given: Record<string, unknown>) {
  const spec = roderActions.find((entry) => entry.type === type)!;
  return {
    type,
    ...Object.fromEntries(spec.fields.filter((f) => !f.required).map((f) => [f.name, null])),
    ...given,
  };
}

test("toolArguments drops null, empty and below-minimum optional values and keeps the rest", () => {
  const schema = {
    type: "object",
    properties: {
      name: { type: "string" },
      note: nullable({ type: "string" }),
      parent: clearable("parent"),
      version: nullable({ type: "integer", minimum: 1 }),
      revision: nullable({ type: "integer", minimum: 0 }),
      flag: nullable({ type: "boolean" }),
      owner: nullable({
        type: "object",
        properties: { type: { type: "string" }, threadId: nullable({ type: "string" }) },
        required: ["type"],
      }),
    },
    required: ["name"],
  };
  expect(
    toolArguments(schema, {
      name: "",
      note: "  ",
      parent: "",
      version: 0,
      revision: 0,
      flag: false,
      owner: { type: "roder", threadId: null },
      stray: null,
      other: "",
    }),
  ).toEqual({ name: "", parent: null, revision: 0, flag: false, owner: { type: "roder" } });
  expect(toolArguments(schema, { name: "x", note: null, parent: null, version: null, owner: null })).toEqual({
    name: "x",
  });
  expect(toolArguments(schema, { name: "x", owner: { threadId: "" } })).toEqual({ name: "x" });
  expect(toolArguments(schema, { name: "x", version: 3, stray: 1 })).toEqual({ name: "x", version: 3, stray: 1 });
  expect(toolArguments(schema, null)).toEqual({});
});

test("every optional field of every Roder and issue tool accepts null, so strict tool calling has a 'not given' value", () => {
  const offenders: string[] = [];
  const visit = (where: string, schema: Record<string, unknown>) => {
    if (Array.isArray(schema.anyOf))
      (schema.anyOf as Record<string, unknown>[]).forEach((variant, at) => visit(`${where}[${at}]`, variant));
    const properties = schema.properties as Record<string, Record<string, unknown>> | undefined;
    if (!properties) return;
    const required = (schema.required as string[] | undefined) ?? [];
    for (const [name, property] of Object.entries(properties)) {
      const types = Array.isArray(property.type) ? property.type : [property.type];
      if (!required.includes(name) && !types.includes("null")) offenders.push(`${where}.${name}`);
      if (Array.isArray(property.enum) && types.includes("null") && !property.enum.includes(null))
        offenders.push(`${where}.${name} (enum without null)`);
      visit(`${where}.${name}`, property);
    }
  };
  for (const tool of roderAgentToolDefinitions) visit(tool.name, tool.parameters as Record<string, unknown>);
  for (const tool of issueToolDefinitions) visit(tool.name, tool.inputSchema);
  visit(roderAgentCreateTool.name, roderAgentCreateTool.parameters);
  expect(offenders).toEqual([]);
});

test("guide reads succeed whatever version and history say (the screenshot case)", async () => {
  const { tool, roders } = await setup();
  const guide = roderGuideFile("guide/commands.md");
  for (const args of [
    { path: "guide/commands.md" },
    { path: "guide/commands.md", version: null },
    { path: "guide/commands.md", version: null, history: null },
    { path: "guide/commands.md", version: 1, history: false },
    { path: "guide/commands.md", version: 0, history: false },
    { path: "guide/commands.md", version: 7 },
  ])
    expect(await tool("roder_files", args)).toEqual(guide);
  // A history read on a guide gets its one version, not an error to loop on.
  expect(await tool("roder_files", { path: "guide/commands.md", version: null, history: true })).toMatchObject({
    ...guide,
    versions: [{ path: "guide/commands.md", version: 0, readOnly: true }],
  });
  await roders.stop();
});

test("roder_files reads files with null and default-filled fields", async () => {
  const { tool, command, roder, roders } = await setup();
  const listed = (await tool("roder_files", { path: null, version: null, history: null })) as { files: unknown[] };
  expect(listed.files).toHaveLength(5);
  expect(await tool("roder_files", { path: "", version: 0, history: false })).toMatchObject({ files: listed.files });
  expect(await tool("roder_files", null)).toMatchObject({ files: listed.files });
  await command({ type: "writeFile", path: "NOTES.md", content: "v2", expectedVersion: 1 });
  for (const args of [
    { path: "NOTES.md", version: null, history: null },
    { path: "NOTES.md", version: 0, history: false },
  ])
    expect(await tool("roder_files", args)).toMatchObject({ path: "NOTES.md", version: 2, content: "v2" });
  // An older version says it is one, so a filled-in version can't pass for the current file.
  expect(await tool("roder_files", { path: "NOTES.md", version: 1, history: false })).toMatchObject({
    version: 1,
    currentVersion: 2,
    note: expect.stringContaining("Omit version"),
  });
  expect(await tool("roder_files", { path: "NOTES.md", version: null, history: true })).toMatchObject({
    versions: [{ version: 2 }, { version: 1 }],
  });
  await expect(tool("roder_files", { path: "NOTES.md", version: 1, history: true })).rejects.toThrow(
    /history: true\} to list the versions, or \{path, version\} to read one/,
  );
  await expect(tool("roder_files", { history: true })).rejects.toThrow(/send \{path: "NOTES.md", history: true\}/);
  expect(roder.id).toBeTruthy();
  await roders.stop();
});

test("roder_memory_read, roder_issue and roder_wake_schedule take null-filled calls", async () => {
  const { tool, command, roder, roders } = await setup();
  expect(await tool("roder_memory_read", null)).toMatchObject({ path: "NOTES.md", version: 1 });
  expect(await tool("roder_memory_read", {})).toMatchObject({ path: "NOTES.md" });
  const { issue } = await command(nullFilled("createIssue", { details: { title: "Ship" } }));
  for (const issueId of [null, ""])
    expect(await tool("roder_issue", { roderId: roder.id, issueId })).toMatchObject({
      issues: [{ id: issue!.id }],
    });
  expect(await tool("roder_issue", { roderId: roder.id, issueId: String(issue!.number) })).toMatchObject({
    issue: { id: issue!.id },
  });
  await expect(tool("roder_issue", { roderId: null, issueId: null })).rejects.toThrow(
    `roderId must be this thread's Roder id, "${roder.id}": send that id`,
  );
  expect(await tool("roder_wake_schedule", { at: Date.now() + 60000, reason: "Check CI" })).toEqual({
    scheduled: true,
  });
  await roders.stop();
});

test("roder_events and roder_acknowledge take null and default-filled calls", async () => {
  const { tool, roder, roders } = await setup();
  for (const filled of [
    { roderId: roder.id, threadId: null, includeAcknowledged: null },
    { roderId: roder.id, threadId: "", includeAcknowledged: false },
  ])
    expect(await tool("roder_events", filled)).toEqual({ roderId: roder.id, unacknowledged: 0, events: [] });
  expect(
    await tool("roder_acknowledge", { roderId: roder.id, eventIds: ["unknown-id"], threadId: null }),
  ).toMatchObject({ acknowledged: [], unknown: ["unknown-id"], remaining: 0 });
  await expect(tool("roder_events", { roderId: null, threadId: null })).rejects.toThrow(
    `roderId must be this thread's Roder id, "${roder.id}": send that id`,
  );
  await roders.stop();
});

test("every roder_command action accepts null for its optional fields", async () => {
  const { command, issues, roders, startWorker } = await setup();
  const created = await command(
    nullFilled("createIssue", {
      details: {
        title: "Parent",
        description: null,
        status: null,
        priority: null,
        owner: null,
        doneCriteria: null,
        outOfScope: null,
        parent: null,
      },
    }),
  );
  expect(created.issue).toMatchObject({ status: "backlog", priority: "normal", owner: { type: "roder" } });
  const parent = created.issue!;
  const child = (
    await command(
      nullFilled("createIssue", {
        details: { title: "Child", status: "todo", doneCriteria: "Done", parent: parent.id, owner: null },
      }),
    )
  ).issue!;

  // editIssue with every other detail null changes only what was given and keeps the parent.
  const edited = await command(
    nullFilled("editIssue", {
      issueId: child.id,
      details: {
        title: "Child, renamed",
        description: null,
        status: null,
        priority: null,
        owner: { type: "roder", threadId: null },
        doneCriteria: null,
        outOfScope: null,
        parent: null,
      },
    }),
  );
  expect(edited.issue).toMatchObject({ title: "Child, renamed", status: "todo", parent: parent.id });
  // "" is the explicit way to detach.
  expect((await command({ type: "editIssue", issueId: child.id, details: { parent: "" } })).issue!.parent).toBeNull();

  await command(nullFilled("commentIssue", { issueId: child.id, text: "Progress" }));
  const url = "https://github.com/RoderAI/roder-desktop/pull/1";
  expect((await command(nullFilled("linkIssuePullRequest", { issueId: child.id, url }))).issue!.pullRequests).toEqual([
    { url, title: "" },
  ]);
  await command(nullFilled("unlinkIssuePullRequest", { issueId: child.id, url }));
  await command(nullFilled("linkIssuePullRequest", { issueId: child.id, url, title: "" }));
  expect((await command(nullFilled("askUser", { issueId: parent.id, question: "Ship?" }))).issue!.status).toBe(
    "needs_you",
  );
  await command(nullFilled("closeIssue", { issueId: parent.id, outcome: "dropped", note: "Not needed" }));

  await command(nullFilled("writeFile", { path: "NOTES.md", content: "Notes", expectedVersion: 1 }));
  await command(nullFilled("restoreFile", { path: "NOTES.md", version: 1, expectedVersion: 2 }));

  // delegate: model and base null, or a model object of empty strings, mean the defaults.
  const delegated = await command(nullFilled("delegate", { issueId: child.id, worker: { objective: "Do the child" } }));
  expect(startWorker).toHaveBeenLastCalledWith(expect.not.objectContaining({ base: expect.anything() }));
  const worker = delegated.worker!;
  const third = (
    await command({ type: "createIssue", details: { title: "Third", status: "todo", doneCriteria: "Done" } })
  ).issue!;
  await command(
    nullFilled("delegate", {
      issueId: third.id,
      worker: { objective: "Do the third" },
      model: { modelProvider: "", model: "", reasoning: "" },
      base: "",
    }),
  );
  expect(startWorker).toHaveBeenLastCalledWith(expect.not.objectContaining({ model: expect.anything() }));

  await command(nullFilled("messageWorker", { threadId: worker.threadId, text: "More", automatic: true }));
  await command(nullFilled("stopWorker", { threadId: worker.threadId }));
  await command(nullFilled("releaseWorker", { threadId: worker.threadId }));
  await command(nullFilled("setStatus", { status: "paused" }));
  // Fields of other action types, filled with null, don't fail the call either.
  await command({ type: "setStatus", status: "paused", issueId: null, details: null, url: "" });
  const fresh = await command(nullFilled("freshConversation", {}));
  expect(fresh.action).toBe("freshConversation");

  const { issues: listed } = (await issues.request("desktop/issues/list", {})) as { issues: Issue[] };
  expect(listed.map((issue) => issue.title).sort()).toEqual(["Child, renamed", "Parent", "Third"]);
  await roders.stop();
});

test("a worker's roder_command accepts null-filled optional fields", async () => {
  const { command, tool, roder, roders } = await setup();
  const issue = (
    await command({ type: "createIssue", details: { title: "Work", status: "todo", doneCriteria: "Done" } })
  ).issue!;
  const { worker } = await command({ type: "delegate", issueId: issue.id, worker: { objective: "Do it" } });
  const asWorker = { threadId: worker!.threadId };
  const send = (action: unknown) =>
    tool("roder_command", { commandId: randomUUID(), roderId: roder.id, expectedRevision: null, action }, asWorker);
  expect(await send(nullFilled("commentIssue", { issueId: issue.id, text: "Started" }))).toMatchObject({
    action: "commentIssue",
  });
  expect(
    await send(
      nullFilled("linkIssuePullRequest", {
        issueId: issue.id,
        url: "https://github.com/RoderAI/roder-desktop/pull/2",
      }),
    ),
  ).toMatchObject({ action: "linkIssuePullRequest" });
  await roders.stop();
});

test("the remaining refusals say what to send instead", async () => {
  const { command, tool, roder, roders } = await setup();
  await expect(
    tool("roder_command", { commandId: "bad id!", roderId: roder.id, expectedRevision: null, action: {} }),
  ).rejects.toThrow(/Send a new unique one/);
  await expect(
    tool("roder_command", { commandId: "c1", roderId: roder.id, expectedRevision: -1, action: { type: "setStatus" } }),
  ).rejects.toThrow(/or null to skip the check/);
  await expect(command({ type: "nope" })).rejects.toThrow(/Set action.type to one of these/);
  await expect(command({ type: "commentIssue", issueId: null, text: "x" })).rejects.toThrow(
    /Missing issueId\. commentIssue takes/,
  );
  const issue = (
    await command({ type: "createIssue", details: { title: "Work", status: "todo", doneCriteria: "Done" } })
  ).issue!;
  await expect(
    command({ type: "delegate", issueId: issue.id, worker: { objective: "x" }, model: { modelProvider: "openai" } }),
  ).rejects.toThrow(/or send model: null to give the worker your own model/);
  await expect(command({ type: "editIssue", issueId: issue.id, details: { status: "bogus" } })).rejects.toThrow(
    /use one of backlog/,
  );
  await roders.stop();
});

test("issues_* tools take null and default-filled optional fields", async () => {
  const directory = await mkdtemp(join(tmpdir(), "issue-tolerance-"));
  directories.push(directory);
  const service = new IssuesService({ storagePath: join(directory, "issues.json") });
  const call = (name: string, args: unknown) => handleIssueToolCall(service, name, args, { threadId: "agent-1" });
  const nulls = (name: string, given: Record<string, unknown>) => {
    const schema = issueToolDefinitions.find((tool) => tool.name === name)!.inputSchema;
    const required = schema.required as string[];
    return {
      ...Object.fromEntries(
        Object.keys(schema.properties)
          .filter((key) => !required.includes(key))
          .map((k) => [k, null]),
      ),
      ...given,
    };
  };

  const { project } = (await call("projects_create", nulls("projects_create", { name: "Desk" }))) as {
    project: IssueProject;
  };
  expect(project).toMatchObject({ name: "Desk", description: "", workspaceId: null });
  expect(await call("projects_list", nulls("projects_list", {}))).toMatchObject({ projects: [{ id: project.id }] });
  expect(await call("projects_read", { id: project.id })).toMatchObject({ project: { id: project.id } });
  const updated = (await call("projects_update", nulls("projects_update", { id: project.id, description: "D" }))) as {
    project: IssueProject;
  };
  expect(updated.project).toMatchObject({ name: "Desk", description: "D", archived: false });

  const { issue: parent } = (await call(
    "issues_create",
    nulls("issues_create", { projectId: project.id, title: "Parent" }),
  )) as { issue: Issue };
  expect(parent).toMatchObject({ status: "backlog", priority: "normal", owner: { type: "roder" }, parent: null });
  const { issue: child } = (await call(
    "issues_create",
    nulls("issues_create", {
      projectId: project.id,
      title: "Child",
      parent: parent.id,
      status: "todo",
      doneCriteria: "Done",
      description: "",
      owner: { type: "roder", threadId: null },
    }),
  )) as { issue: Issue };
  expect(child).toMatchObject({ parent: parent.id, status: "todo" });

  // The same fill on update changes only what was given.
  const { issue: edited } = (await call(
    "issues_update",
    nulls("issues_update", { id: child.id, title: "Child, renamed", description: "", projectId: "" }),
  )) as { issue: Issue };
  expect(edited).toMatchObject({ title: "Child, renamed", parent: parent.id, status: "todo", doneCriteria: "Done" });
  expect(
    ((await call("issues_update", nulls("issues_update", { id: child.id, parent: "" }))) as { issue: Issue }).issue
      .parent,
  ).toBeNull();

  const listAll = (await call("issues_list", nulls("issues_list", {}))) as { issues: Issue[] };
  expect(listAll.issues).toHaveLength(2);
  expect(
    ((await call("issues_list", { projectId: "", status: "", threadId: null, query: "" })) as { issues: Issue[] })
      .issues,
  ).toHaveLength(2);
  expect(
    ((await call("issues_list", nulls("issues_list", { threadId: "" }))) as { issues: Issue[] }).issues,
  ).toHaveLength(2);

  await call("issues_read", { id: child.id });
  await call("issues_comment", { id: child.id, text: "Note" });
  const url = "https://github.com/RoderAI/roder-desktop/pull/3";
  expect(
    (
      (await call("issues_link_pull_request", nulls("issues_link_pull_request", { id: child.id, url }))) as {
        issue: Issue;
      }
    ).issue.pullRequests,
  ).toEqual([{ url, title: "" }]);
  expect(
    ((await call("issues_ask_user", nulls("issues_ask_user", { id: parent.id, question: "Go?" }))) as { issue: Issue })
      .issue.status,
  ).toBe("needs_you");
  await call("issues_close", { id: parent.id, outcome: "dropped", note: "No" });
  await call("issues_delete", { id: child.id });
  await expect(call("issues_launch", { id: parent.id })).rejects.toThrow(/reopen the issue/);
});

test("roder_create and roder_workspaces take null-filled calls", async () => {
  const request = vi.fn<(method: string, params: unknown) => Promise<unknown>>(async (method) => {
    if (method === "thread/read") return { thread: { workspaceId: "ws-caller" } };
    if (method === "workspace/list") return { workspaces: [{ id: "ws-caller", name: "Caller" }] };
    return { created: true };
  });
  await createRoderAgentFromTool(
    {
      name: "Build",
      mission: "Ship",
      workspaceId: null,
      workspaceName: "",
      modelProvider: null,
      model: null,
      reasoning: null,
    },
    "caller",
    request,
  );
  expect(request).toHaveBeenLastCalledWith("desktop/roders/create", {
    name: "Build",
    mission: "Ship",
    workspaceId: "ws-caller",
  });
  expect(await listRoderAgentWorkspaces(null, request)).toMatchObject({ workspaces: [{ id: "ws-caller" }] });
  await expect(listRoderAgentWorkspaces({ extra: 1 }, request)).rejects.toThrow(
    /takes no arguments: send an empty object \{\}/,
  );
});
