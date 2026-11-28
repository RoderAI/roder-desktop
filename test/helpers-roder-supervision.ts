// A Roder with workers on a fake engine shaped like roder-app-server, for the
// supervision and routed-answer tests. Services and directories are cleaned
// up after each test.
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { afterEach } from "vitest";
import { IssuesService } from "../electron/issues/service";
import { createRoderAgentService } from "../electron/roder-agents/service";
import type { StartWorkerThread } from "../electron/roder-agents/workers";
import type { Issue } from "../src/types/issues";
import type { RoderAgentDetail, RoderEvent, RoderWorker } from "../src/types/roder-agents";

const directories: string[] = [];
const services: { stop: () => Promise<void> }[] = [];
afterEach(async () => {
  for (const service of services.splice(0)) await service.stop();
  for (const path of directories.splice(0)) await rm(path, { recursive: true, force: true });
});

type Call = { method: string; params: Record<string, unknown> };
type EngineTurn = { id: string; status: string; items: Record<string, unknown>[] };
type Result = { revision: number; summary: string; issue?: Issue; worker?: RoderWorker };

/**
 * A fake engine shaped like roder-app-server: `thread/read {includeTurns}`
 * returns each turn with its items, `turn/completed` carries `{threadId,
 * turn: {id, status, items: []}}`. Threads are busy from `turn/start` until
 * the test ends the turn.
 */
export function engine() {
  const calls: Call[] = [];
  const threads = new Map<string, { busy: boolean; turns: EngineTurn[] }>();
  let workers = 0;
  let roderThreads = 0;
  /** Failures for the next `turn/start` calls. */
  const faults = { refuseStarts: 0, loseStartReplies: 0 };
  const request = async (method: string, value: unknown): Promise<unknown> => {
    const params = (value ?? {}) as Record<string, unknown>;
    calls.push({ method, params });
    if (method === "thread/start") {
      const id = params.cwd ? `worker-${++workers}` : `roder-thread-${++roderThreads}`;
      threads.set(id, { busy: false, turns: [] });
      return { thread: { id } };
    }
    if (method === "thread/read") {
      const thread = threads.get(params.threadId as string);
      if (!thread) return { thread: null };
      return {
        thread: {
          id: params.threadId,
          status: { type: thread.busy ? "active" : "idle" },
          turns: params.includeTurns ? structuredClone(thread.turns) : undefined,
        },
      };
    }
    if (method === "turn/start") {
      if (faults.refuseStarts > 0) {
        faults.refuseStarts--;
        // A refused start is not a turn the engine has.
        calls.pop();
        throw new Error("engine refused the turn");
      }
      const thread = threads.get(params.threadId as string)!;
      const turn = {
        id: `${params.threadId as string}-turn-${thread.turns.length + 1}`,
        status: "inProgress",
        items: [],
      };
      thread.turns.push(turn);
      thread.busy = true;
      if (faults.loseStartReplies > 0) {
        // The engine started the turn, but its reply never reached the app.
        faults.loseStartReplies--;
        throw new Error("connection reset");
      }
      return { turnId: turn.id };
    }
    if (method === "turn/interrupt") return {};
    if (method === "memory/query") return { results: [] };
    return {};
  };
  /** Starts on the engine are the app's; their text is the first input item. */
  const turnsOn = (threadId: string) =>
    calls
      .filter((call) => call.method === "turn/start" && call.params.threadId === threadId)
      .map((call) => (call.params.input as { text: string }[])[0].text);
  /** End a thread's current turn with `status`, a final message and an optional error. */
  const end = (threadId: string, status: string, text?: string, error?: string) => {
    const thread = threads.get(threadId)!;
    const turn = thread.turns.at(-1)!;
    turn.status = status;
    turn.items = [
      { type: "reasoning", id: "r", summary: ["thinking"] },
      { type: "agentMessage", id: "m0", text: "Working on it", phase: "commentary" },
      ...(text === undefined ? [] : [{ type: "agentMessage", id: "m1", text }]),
      { type: "agentMessage", id: "m2", text: "private reasoning", phase: "reasoning" },
    ];
    thread.busy = false;
    return {
      threadId,
      turn: { id: turn.id, items: [], status, ...(error ? { error: { message: error } } : {}) },
    };
  };
  const busy = (threadId: string, value: boolean) => {
    threads.get(threadId)!.busy = value;
  };
  return { request, calls, turnsOn, end, busy, threads, faults };
}

export const fakeStarter =
  (request: (method: string, params: unknown) => Promise<unknown>): StartWorkerThread =>
  async (spec) => {
    const started = (await request("thread/start", { cwd: `/worktrees/${spec.branch}` })) as { thread: { id: string } };
    return {
      threadId: started.thread.id,
      worktreePath: `/worktrees/${spec.branch}`,
      branch: spec.branch,
      base: spec.base ?? "origin/main",
    };
  };

export async function setup() {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "roder-supervision-")));
  directories.push(directory);
  const fake = engine();
  const hooks = { comments: true };
  const issues = new IssuesService({
    storagePath: join(directory, "issues", "issues.json"),
    // `hooks.comments = false` drops the issue service's call, as a crash right after its write would.
    onUserComment: (comment) => void (hooks.comments ? current.onUserComment(comment) : undefined),
  });
  const open = async () => {
    const service = createRoderAgentService({
      directory: join(directory, "roders"),
      request: fake.request,
      issues,
      startWorker: fakeStarter(fake.request),
    });
    services.push(service);
    await service.start();
    return service;
  };
  let current = await open();
  const created = (await current.handleRequest("desktop/roders/create", {
    name: "Release",
    mission: "Ship releases",
    workspaceId: "ws",
  })) as RoderAgentDetail;
  const id = created.id;
  const roderThread = created.threadId;
  await issues.request(
    "desktop/projects/ensureWorkspace",
    { workspaceId: "ws", name: "Release", roderThreadId: roderThread },
    { type: "user" },
  );
  await current.handleRequest("desktop/roders/update", { id, maxConcurrentWorkers: 8 });
  const roders = () => current;
  const command = (action: unknown) =>
    current.handleTool(
      "roder_command",
      { commandId: randomUUID(), roderId: id, action },
      { threadId: roderThread },
    ) as Promise<Result>;
  /** A todo issue delegated to a new worker, whose first turn is running. */
  const delegated = async (title: string) => {
    const { issue } = await command({
      type: "createIssue",
      details: { title, status: "todo", doneCriteria: `${title} works` },
    });
    const { worker } = await command({ type: "delegate", issueId: issue!.id, worker: { objective: `Do ${title}` } });
    return { issue: issue!, threadId: worker!.threadId };
  };
  const read = async () => (await current.handleRequest("desktop/roders/read", { id })) as RoderAgentDetail;
  const events = async () =>
    ((await current.handleRequest("desktop/roders/events", { id })) as { events: RoderEvent[] }).events;
  const issue = async (issueId: string) => (await issues.request("desktop/issues/read", { id: issueId })).issue;
  const reports = async (issueId: string) => (await issue(issueId)).activity.filter((entry) => entry.kind === "report");
  /** The engine ended a worker's turn and said so. */
  const finish = async (threadId: string, status = "completed", text?: string, error?: string) => {
    const params = fake.end(threadId, status, text, error);
    await current.onNotification("turn/completed", params);
    return params;
  };
  /** Stop this service and start another on the same state, as an app restart does. */
  const restart = async () => {
    await current.stop();
    current = await open();
  };
  const enable = () => current.handleRequest("desktop/roders/update", { id, enabled: true });
  const tool = (name: string, args: unknown) => current.handleTool(name, args, { threadId: roderThread });
  return {
    fake,
    hooks,
    issues,
    id,
    roderThread,
    roders,
    command,
    delegated,
    read,
    events,
    issue,
    reports,
    finish,
    restart,
    enable,
    tool,
  };
}
