// Slice 9: routed answers. The user's answer to a question on a Roder's issue
// goes straight to the worker thread that asked, once, across retries and
// restarts; an answer that can't reach its thread is held and handed to the
// Roder with the reason.
import { expect, test } from "vitest";
import { DesktopAgentTools } from "../electron/agents/desktop-agent-tools";
import { roderAgentLegacyToolDefinitions, roderAgentToolDefinitions } from "../electron/roder-agents/service";
import type { IssueActivity } from "../src/types/issues";
import { setup } from "./helpers-roder-supervision";

type Setup = Awaited<ReturnType<typeof setup>>;

/** A worker that finished its first turn on an issue, and the Roder's question to the user about it. */
async function asked(s: Setup, question = "Which branch should the release use?") {
  const { issue, threadId } = await s.delegated("Release notes");
  await s.finish(threadId, "completed", "Status: done\nDrafted the notes.");
  await s.command({ type: "askUser", issueId: issue.id, question });
  expect(await s.issue(issue.id)).toMatchObject({ status: "needs_you", owner: { type: "user" } });
  return { issue, threadId };
}

/** The user types an answer into the issue's Answer and hand back box. */
async function answer(s: Setup, issueId: string, text: string, tick = true): Promise<IssueActivity> {
  const { issue } = await s.issues.request("desktop/issues/comment", { id: issueId, text }, { type: "user" });
  // The Roder service hears about the comment through the issue service's hook; a tick runs after it.
  if (tick) await s.roders().tick();
  return issue.activity.at(-1)!;
}

const comment = async (s: Setup, issueId: string, entryId: string) =>
  (await s.issue(issueId)).activity.find((entry) => entry.id === entryId)!;
const answersTo = (s: Setup, threadId: string, text: string) =>
  s.fake.turnsOn(threadId).filter((turn) => turn.includes(text));

test("an answer reaches the worker that asked once, across a refused start, a lost reply and restarts", async () => {
  const s = await setup();
  const { issue, threadId } = await asked(s);

  // The engine refuses the first start, and starts the second but its reply is lost.
  s.fake.faults.refuseStarts = 1;
  s.fake.faults.loseStartReplies = 1;
  const entry = await answer(s, issue.id, "Use the main branch.", false);
  expect(entry.delivery).toEqual({ state: "queued", threadId });
  // The issue goes back to the thread that asked.
  expect(await s.issue(issue.id)).toMatchObject({ status: "in_progress", owner: { type: "thread", threadId } });
  expect(answersTo(s, threadId, "Use the main branch.")).toHaveLength(0);
  expect((await s.read()).answers).toMatchObject([{ id: entry.id, state: "queued" }]);
  expect((await s.read()).outbox).toMatchObject([{ id: `${entry.id}:answer`, attempts: 1 }]);

  // The app restarts. Its first pass starts the turn but never hears that it did; the next pass
  // finds the turn on the thread and counts the answer as sent instead of sending it again.
  await s.restart();
  expect(answersTo(s, threadId, "Use the main branch.")).toHaveLength(1);
  expect((await s.read()).outbox).toMatchObject([{ id: `${entry.id}:answer`, phase: "sending", attempts: 2 }]);
  expect((await comment(s, issue.id, entry.id)).delivery?.state).toBe("queued");

  // Another restart: the thread already has the turn, so nothing is sent again.
  await s.restart();
  await s.roders().tick();
  await s.roders().tick();
  const sent = answersTo(s, threadId, "Use the main branch.");
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain("Which branch should the release use?");
  expect((await s.read()).outbox).toHaveLength(0);
  expect((await comment(s, issue.id, entry.id)).delivery).toEqual({ state: "sent", threadId });

  // The turn the answer started completes: the answer is answered.
  await s.finish(threadId, "completed", "Status: done\nReleased from main.");
  await s.restart();
  await s.roders().tick();
  expect(answersTo(s, threadId, "Use the main branch.")).toHaveLength(1);
  expect((await s.read()).answers).toMatchObject([{ id: entry.id, state: "answered", mirrored: true }]);
  expect((await comment(s, issue.id, entry.id)).delivery).toEqual({ state: "answered", threadId });

  // The Roder hears about the answer once, and is told not to relay it.
  const comments = (await s.events()).filter((event) => event.kind === "userComment");
  expect(comments).toHaveLength(1);
  expect(comments[0].summary).toContain(`straight to thread ${threadId}`);
});

test("an answer the Roder service never heard about before a restart is delivered once afterwards", async () => {
  const s = await setup();
  const { issue, threadId } = await asked(s);
  s.hooks.comments = false;
  const entry = await answer(s, issue.id, "Ship on Friday.", false);
  expect((await comment(s, issue.id, entry.id)).delivery?.state).toBe("queued");
  expect(answersTo(s, threadId, "Ship on Friday.")).toHaveLength(0);

  s.hooks.comments = true;
  await s.restart();
  await s.roders().tick();
  await s.roders().tick();
  expect(answersTo(s, threadId, "Ship on Friday.")).toHaveLength(1);
  expect((await comment(s, issue.id, entry.id)).delivery?.state).toBe("sent");
  expect((await s.events()).filter((event) => event.kind === "userComment")).toHaveLength(1);
});

test("an answer to a thread the Roder or the user stopped is held and handed to the Roder with the reason", async () => {
  const s = await setup();
  const { issue, threadId } = await asked(s);
  await s.command({ type: "stopWorker", threadId });
  const entry = await answer(s, issue.id, "Use main.");

  expect(answersTo(s, threadId, "Use main.")).toHaveLength(0);
  expect((await comment(s, issue.id, entry.id)).delivery).toEqual({
    state: "held",
    threadId,
    reason: `the Roder stopped thread ${threadId}`,
  });
  const held = await s.issue(issue.id);
  expect(held.owner).toEqual({ type: "roder" });
  expect(held.activity.at(-1)).toMatchObject({
    kind: "updated",
    actor: { type: "roder" },
    text: `Answer held from thread ${threadId}: the Roder stopped thread ${threadId} · Owner: Roder`,
  });
  const [event] = (await s.events()).filter((candidate) => candidate.kind === "userComment");
  expect(event.summary).toContain("Use main.");
  expect(event.summary).toContain(`held this answer to thread ${threadId}: the Roder stopped thread ${threadId}`);

  // The user stopped the next one: their stop is the reason.
  const second = await asked(s, "Tag it?");
  await s.roders().handleRequest("desktop/roders/workers/stop", { id: s.id, threadId: second.threadId });
  const reply = await answer(s, second.issue.id, "Yes, tag it.");
  expect((await comment(s, second.issue.id, reply.id)).delivery).toMatchObject({
    state: "held",
    reason: `the user stopped thread ${second.threadId}; only they can restart it`,
  });
  expect(answersTo(s, second.threadId, "Yes, tag it.")).toHaveLength(0);
});

test("an answer waiting behind a running turn is cancelled when the user stops the worker", async () => {
  const s = await setup();
  // The worker's first turn is still running when the Roder asks.
  const { issue, threadId } = await s.delegated("Long migration");
  await s.command({ type: "askUser", issueId: issue.id, question: "Drop the old table?" });
  const entry = await answer(s, issue.id, "Keep it for a week.");
  expect((await s.read()).outbox.map((delivery) => delivery.id)).toEqual([`${entry.id}:answer`]);

  await s.roders().handleRequest("desktop/roders/workers/stop", { id: s.id, threadId });
  await s.finish(threadId, "interrupted");
  expect(answersTo(s, threadId, "Keep it for a week.")).toHaveLength(0);
  expect((await comment(s, issue.id, entry.id)).delivery).toMatchObject({ state: "cancelled", threadId });
  expect((await s.issue(issue.id)).owner).toEqual({ type: "roder" });
  const held = (await s.events()).find((event) => event.kind === "answerHeld")!;
  expect(held).toMatchObject({ threadId, issueId: issue.id });
  expect(held.summary).toContain(`cancelled this answer to thread ${threadId}`);
});

test("an answer to the Roder's own question isn't routed to a thread", async () => {
  const s = await setup();
  const { issue } = await s.command({
    type: "createIssue",
    details: { title: "Pick a name", status: "todo", doneCriteria: "It has a name" },
  });
  await s.command({ type: "askUser", issueId: issue!.id, question: "What should we call it?" });
  const entry = await answer(s, issue!.id, "Call it Comet.");
  expect(entry.delivery).toBeUndefined();
  expect((await s.issue(issue!.id)).owner).toEqual({ type: "roder" });
  expect((await s.read()).answers).toEqual([]);
  const [event] = (await s.events()).filter((candidate) => candidate.kind === "userComment");
  expect(event.summary).toContain("Call it Comet.");
});

test("new threads aren't offered roder_memory_read or roder_memory_write, and older threads can still read notes", async () => {
  const names = roderAgentToolDefinitions.map((tool) => tool.name as string);
  expect(names).not.toContain("roder_memory_read");
  expect(names).not.toContain("roder_memory_write");
  const bridge = new DesktopAgentTools(
    [...roderAgentToolDefinitions, ...roderAgentLegacyToolDefinitions].map((tool) => ({
      ...tool,
      ...(roderAgentLegacyToolDefinitions.some((legacy) => legacy.name === tool.name)
        ? { advertised: false as const }
        : {}),
      execute: async () => ({ ok: tool.name }),
    })),
    async () => ({}),
  );
  const offered = (bridge.threadStartParams({}).externalTools as { name: string }[]).map((tool) => tool.name);
  expect(offered).toContain("roder_files");
  expect(offered).not.toContain("roder_memory_read");

  const s = await setup();
  expect(await s.tool("roder_memory_read", {})).toMatchObject({ path: "NOTES.md", version: 1 });
});
