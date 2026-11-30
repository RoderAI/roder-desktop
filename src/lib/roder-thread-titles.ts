// Titles the app keeps for sessions, Roders, and workers.
//
// The engine titles a thread from its first user message, cut at about 70
// characters, and has no request to set a title. A Roder's first message
// starts with the app's turn context (roder-turn-message.ts) and a worker's
// with who sent it (electron/roder-agents/worker-brief.ts), so the engine's
// title for either reads as the app's own text. The app knows better: the
// Roder registry names each Roder's threads and workers, and the issue store
// links each worker to its issue. Both are on disk, so the titles here come
// back the same after a restart, without asking the engine for anything.
import { isRemoteRunner } from "@/lib/cloud-machines";
import { RODER_TURN_CONTEXT_START } from "@/lib/roder-turn-message";
import type { Issue } from "@/types/issues";
import type { RoderThread, Workspace } from "@/types/roder";
import type { RoderAgent } from "@/types/roder-agents";

export type RoderThreadRole = "roder" | "worker";
export type RoderThreadTitle = { title: string; role: RoderThreadRole };
export type GeneratedSessionTitle = { title: string; openingPreviews: string[] };

/** What the app knows about its Roder threads, by thread id. */
export type RoderThreadTitles = {
  /** Every Roder's threads and its current workers. */
  threads: Record<string, RoderThreadTitle>;
  /** `#<number> <title>` of the issue each thread is linked to, for workers a Roder has released. */
  issues: Record<string, string>;
};

/** A worker's first message starts with this (worker-brief.ts). */
const WORKER_SENDER = /^\s*\[From the Roder "[^"]*"\]\s*/u;
/** Enough of the turn context marker to survive the engine's cut. */
const TURN_CONTEXT_PREFIX = RODER_TURN_CONTEXT_START.slice(0, "[Roder turn context".length);
const TITLE_MAX = 72;

/** A Roder thread whose Roder the app no longer knows. */
export const RODER_THREAD_FALLBACK_TITLE = "Roder conversation";
/** A worker whose objective is empty. */
export const WORKER_THREAD_FALLBACK_TITLE = "Worker thread";

export function issueThreadTitle(issue: Pick<Issue, "number" | "title">): string {
  return `#${issue.number} ${issue.title.replace(/\s+/g, " ").trim()}`.trim();
}

export function roderThreadTitles(
  roders: readonly Pick<RoderAgent, "name" | "threadId" | "previousThreadIds" | "workers">[],
  issues: readonly Pick<Issue, "id" | "number" | "title" | "threadIds">[],
): RoderThreadTitles {
  const issueById = new Map(issues.map((issue) => [issue.id, issue]));
  const issueTitles: Record<string, string> = {};
  for (const issue of issues) for (const threadId of issue.threadIds) issueTitles[threadId] ??= issueThreadTitle(issue);
  const threads: Record<string, RoderThreadTitle> = {};
  for (const roder of roders) {
    for (const worker of roder.workers) {
      const issue = worker.issueId ? issueById.get(worker.issueId) : undefined;
      threads[worker.threadId] = {
        role: "worker",
        title: issue ? issueThreadTitle(issue) : shortTitle(worker.objective) || WORKER_THREAD_FALLBACK_TITLE,
      };
    }
    // The Roders page lists earlier threads as "Conversation 1", "Conversation 2", …
    roder.previousThreadIds.forEach((threadId, index) => {
      threads[threadId] = { role: "roder", title: `${roder.name} · Conversation ${index + 1}` };
    });
    threads[roder.threadId] = { role: "roder", title: roder.name };
  }
  return { threads, issues: issueTitles };
}

type TitledThread = Pick<RoderThread, "id" | "name" | "preview" | "roderTitle">;

/**
 * The thread with the app's title, when it is a Roder thread or a worker: from
 * `titles` when the app knows it, else from the engine's title with the app's
 * text taken out. An ordinary session may replace its opening-message preview
 * with a generated title, but not a distinct title returned by its backend.
 */
export function withRoderThreadTitle<T extends TitledThread>(
  thread: T,
  titles: RoderThreadTitles | null,
  generatedTitle?: GeneratedSessionTitle,
): T {
  const engineName = thread.roderTitle ? thread.roderTitle.engineName : (thread.name ?? null);
  const enginePreview = thread.roderTitle ? thread.roderTitle.enginePreview : thread.preview;
  const named = engineName?.trim();
  const replacesPreview =
    !named ||
    /^untitled (agent|thread)$/i.test(named) ||
    generatedTitle?.openingPreviews.includes(harnessOpeningPreview(named));
  const next =
    desktopTitle(thread.id, engineName, enginePreview, titles) ??
    (generatedTitle && replacesPreview ? { role: "generated" as const, title: generatedTitle.title } : null);
  if (!next) {
    if (!thread.roderTitle) return thread;
    const { roderTitle: _origin, ...rest } = thread;
    return { ...rest, name: engineName, preview: enginePreview } as T;
  }
  if (thread.name === next.title && thread.preview === next.title && thread.roderTitle?.role === next.role)
    return thread;
  return {
    ...thread,
    name: next.title,
    preview: next.title,
    roderTitle: { role: next.role, engineName, enginePreview },
  };
}

// Match the harness's whitespace-folded preview, including its 72-character
// truncation. Renderer and external backend previews can instead use a first line.
export function openingMessagePreviews(prompt: string, optimisticPreview: string): string[] {
  return [...new Set([harnessOpeningPreview(prompt), harnessOpeningPreview(optimisticPreview)])].filter(Boolean);
}

function harnessOpeningPreview(text: string): string {
  const folded = text.trim().replace(/\s+/g, " ");
  const chars = Array.from(folded);
  return chars.length > TITLE_MAX ? `${chars.slice(0, TITLE_MAX - 3).join("")}...` : folded;
}

function desktopTitle(
  threadId: string,
  engineName: string | null,
  enginePreview: string,
  titles: RoderThreadTitles | null,
): RoderThreadTitle | null {
  const known = titles?.threads[threadId];
  if (known) return known;
  const engine = [engineName ?? "", enginePreview ?? ""];
  const sent = engine.find((text) => WORKER_SENDER.test(text));
  if (sent !== undefined)
    return {
      role: "worker",
      title: titles?.issues[threadId] ?? (shortTitle(sent.replace(WORKER_SENDER, "")) || WORKER_THREAD_FALLBACK_TITLE),
    };
  if (engine.some((text) => text.trimStart().startsWith(TURN_CONTEXT_PREFIX)))
    return { role: "roder", title: RODER_THREAD_FALLBACK_TITLE };
  return null;
}

/** The first line of `text`, folded and cut like the engine's titles. */
function shortTitle(text: string): string {
  const line =
    text
      .split("\n")
      .map((entry) => entry.replace(/\s+/g, " ").trim())
      .find(Boolean) ?? "";
  return line.length <= TITLE_MAX ? line : `${line.slice(0, TITLE_MAX - 3).trimEnd()}...`;
}

/**
 * Where the sidebar lists each Roder worker: its Roder's project, the folder
 * its workspace opens in, instead of the worktree it runs in. Workers on a
 * remote runner, or in a workspace the app no longer has, keep their own folder.
 */
export function roderWorkerProjectPaths(
  threads: readonly Pick<RoderThread, "id" | "workspaceId" | "roderTitle" | "runner">[],
  workspaces: readonly Pick<Workspace, "id" | "roots" | "defaultRootId">[],
): Map<string, string> {
  const paths = new Map<string, string>();
  for (const thread of threads) {
    if (thread.roderTitle?.role !== "worker" || !thread.workspaceId || isRemoteRunner(thread.runner)) continue;
    const workspace = workspaces.find((entry) => entry.id === thread.workspaceId);
    const root = workspace?.roots.find((entry) => entry.id === workspace.defaultRootId);
    if (root?.path) paths.set(thread.id, root.path);
  }
  return paths;
}
