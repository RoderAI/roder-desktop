// Routed answers: the user's answer to a question on a Roder's issue goes
// straight to the worker thread that asked, modelled on the reference
// coordinator design's routed answers.
//
// The issue service marks the answering comment `delivery: queued` with the
// asking thread (the one that held the issue when askUser recorded the
// question). Here it becomes a `RoderAnswer` in the Roder record and, when the
// worker can take it, a `<commentId>:answer` delivery in the same record's
// outbox. Both are saved in one write, and the outbox's `sending` phase tells
// after a crash whether the turn already started, so an answer reaches its
// thread at most once across retries and restarts; a queued comment the
// Roder service never saw (a restart cut it off) is picked up from the issue
// board.
//
// States: queued (in the outbox), sent (its turn started), answered (that
// turn completed), held (never queued: the thread is stopped, held or gone)
// and cancelled (dropped from the outbox before it went out). A held or
// cancelled answer hands the issue to the Roder with the reason, both in the
// issue's activity and as an event.
import type { Issue, IssueActivity } from "../../src/types/issues";
import type { RoderAgent, RoderAnswer, RoderWorker } from "../../src/types/roder-agents";
import type { IssuesService } from "../issues/service";
import { roderAnswerBlocked, type RoderAnswerChange, type RoderWorkers } from "./workers";

type ObjectValue = Record<string, unknown>;

/** Answers a Roder keeps; the oldest finished ones whose state the issue already shows go first. */
export const RODER_ANSWER_LIMIT = 500;
const ANSWER_STATES = ["queued", "sent", "answered", "held", "cancelled"] as const;

/** Fill `answers` on records written before routed answers existed, and check it. */
export function loadRoderAnswers(entry: ObjectValue): void {
  entry.answers ??= [];
  if (!Array.isArray(entry.answers) || entry.answers.length > RODER_ANSWER_LIMIT)
    throw new Error("Invalid Roder answers");
  for (const value of entry.answers as RoderAnswer[]) {
    if (
      !value ||
      typeof value.id !== "string" ||
      !value.id ||
      typeof value.issueId !== "string" ||
      typeof value.threadId !== "string" ||
      !ANSWER_STATES.includes(value.state) ||
      (value.reason !== null && typeof value.reason !== "string") ||
      (value.turnId !== null && typeof value.turnId !== "string") ||
      !Number.isFinite(value.updatedAt) ||
      typeof value.mirrored !== "boolean"
    )
      throw new Error("Invalid Roder answer");
  }
}

/** What the worker reads: the question it asked and the user's answer. */
export function roderAnswerMessage(issue: Issue, entry: IssueActivity): string {
  const question = issue.activity.findLast((item) => item.kind === "question" && item.createdAt <= entry.createdAt);
  return [
    `The user answered the question on issue #${issue.number} ${issue.title}.`,
    ...(question ? ["", "Question:", question.text] : []),
    "",
    "Answer:",
    entry.text,
    "",
    "Continue the work with this answer, then end with your report.",
  ].join("\n");
}

/** What the Roder's event says about where the answer went. */
export function roderAnswerNote(answer: Pick<RoderAnswer, "state" | "threadId" | "reason">): string {
  if (answer.state === "held" || answer.state === "cancelled")
    return `The app ${answer.state === "held" ? "held" : "cancelled"} this answer to thread ${answer.threadId}: ${answer.reason ?? "no reason given"}. The issue is yours now: resume the thread with the answer (messageWorker), delegate a new one, or askUser.`;
  return `The app is delivering this answer straight to thread ${answer.threadId}, which asked. Don't relay it with messageWorker.`;
}

type Options = {
  workers: Pick<RoderWorkers, "answer">;
  issues?: Partial<Pick<IssuesService, "answerDelivery" | "request">>;
  request: (method: string, params: unknown) => Promise<unknown>;
};

export function createRoderAnswers(options: Options) {
  function trim(roder: RoderAgent) {
    while (roder.answers.length > RODER_ANSWER_LIMIT) {
      const at = roder.answers.findIndex(
        (answer) => answer.mirrored && answer.state !== "queued" && answer.state !== "sent",
      );
      roder.answers.splice(at === -1 ? 0 : at, 1);
    }
  }

  function set(answer: RoderAnswer, state: RoderAnswer["state"], patch: Partial<RoderAnswer> = {}) {
    Object.assign(answer, patch, { state, updatedAt: Date.now(), mirrored: false });
  }

  return {
    /**
     * Route a user's comment that the issue service marked queued. Returns
     * the answer, or null when the comment isn't a routed answer. Routing the
     * same comment again returns the answer it already has.
     */
    route(roder: RoderAgent, issue: Issue, entry: IssueActivity): RoderAnswer | null {
      if (entry.kind !== "comment" || entry.actor.type !== "user" || !entry.delivery) return null;
      const known = roder.answers.find((answer) => answer.id === entry.id);
      if (known) return known;
      if (entry.delivery.state !== "queued") return null;
      const threadId = entry.delivery.threadId;
      const worker = roder.workers.find((candidate) => candidate.threadId === threadId);
      const reason = roderAnswerBlocked(worker, threadId);
      const answer: RoderAnswer = {
        id: entry.id,
        issueId: issue.id,
        threadId,
        state: reason ? "held" : "queued",
        reason,
        turnId: null,
        updatedAt: Date.now(),
        mirrored: !reason,
      };
      if (!reason) options.workers.answer(roder, worker!, entry.id, roderAnswerMessage(issue, entry));
      roder.answers.push(answer);
      trim(roder);
      return answer;
    },

    /** The outbox sent or dropped an answer. Returns it when it was dropped, for the Roder's event. */
    changed(roder: RoderAgent, change: RoderAnswerChange): RoderAnswer | null {
      const answer = roder.answers.find((entry) => entry.id === change.commentId);
      if (!answer || (answer.state !== "queued" && answer.state !== "sent")) return null;
      if (change.state === "sent") {
        set(answer, "sent", { turnId: change.turnId });
        return null;
      }
      set(answer, "cancelled", { reason: change.reason });
      return answer;
    },

    /** A worker's turn ended: an answer whose turn completed is answered. */
    async settled(roder: RoderAgent, worker: RoderWorker): Promise<void> {
      const sent = roder.answers.filter((answer) => answer.threadId === worker.threadId && answer.state === "sent");
      if (!sent.length) return;
      const result = (await options.request("thread/read", { threadId: worker.threadId, includeTurns: true })) as {
        thread?: { turns?: { id?: unknown; status?: unknown }[] };
      } | null;
      const turns = Array.isArray(result?.thread?.turns) ? result.thread.turns : [];
      for (const answer of sent) {
        const turn = answer.turnId ? turns.find((entry) => entry.id === answer.turnId) : undefined;
        if (turn?.status === "completed") set(answer, "answered");
      }
    },

    /** Answers whose state the issue doesn't show yet. */
    unmirrored(roder: RoderAgent): RoderAnswer[] {
      return roder.answers.filter((answer) => !answer.mirrored).map((answer) => ({ ...answer }));
    },

    /**
     * Show an answer's state on its comment (and hand the issue to the Roder
     * when it was held or cancelled). Runs outside the Roder service's queue.
     */
    async mirror(answer: RoderAnswer): Promise<void> {
      if (!options.issues?.answerDelivery) return;
      await options.issues.answerDelivery({
        issueId: answer.issueId,
        entryId: answer.id,
        state: answer.state,
        reason: answer.reason,
      });
    },

    /** The answer's state is on its comment, unless it moved on since `shown` was read. */
    mirrored(roder: RoderAgent, shown: RoderAnswer): boolean {
      const answer = roder.answers.find((entry) => entry.id === shown.id);
      if (!answer || answer.mirrored || answer.state !== shown.state || answer.updatedAt !== shown.updatedAt)
        return false;
      answer.mirrored = true;
      return true;
    },

    /**
     * Comments the issue board shows as queued that this Roder never routed:
     * a restart cut them off between the issue's write and the Roder's.
     */
    async missed(roder: RoderAgent, roderThreadIds: Set<string>): Promise<{ issue: Issue; entry: IssueActivity }[]> {
      if (!options.issues?.request) return [];
      const known = new Set(roder.answers.map((answer) => answer.id));
      const { projects } = await options.issues.request("desktop/projects/list", {});
      const ids = new Set(
        projects
          .filter((project) => project.roderThreadId && roderThreadIds.has(project.roderThreadId))
          .map((project) => project.id),
      );
      if (!ids.size) return [];
      const { issues } = await options.issues.request("desktop/issues/list", {});
      const found: { issue: Issue; entry: IssueActivity }[] = [];
      for (const issue of issues) {
        if (!ids.has(issue.projectId)) continue;
        for (const entry of issue.activity)
          if (entry.delivery?.state === "queued" && !known.has(entry.id)) found.push({ issue, entry });
      }
      return found;
    },
  };
}

export type RoderAnswers = ReturnType<typeof createRoderAnswers>;
