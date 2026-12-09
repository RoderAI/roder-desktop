import type { ConversationMessage } from "@/types/roder";

export type GoalRuntimeMessageKind = "continuation" | "resumed" | "objectiveUpdated" | "budgetLimit" | "status";

export type GoalRuntimeMessage = {
  kind: GoalRuntimeMessageKind;
  label: string;
  objective?: string;
};

// The upstream goal runtime (roder-core/src/goals) injects these prompts as plain
// user messages with no metadata, so they can only be recognized by their
// fixed opening line. Keep in sync with the upstream prompt templates.
const prefixes: Array<{ kind: GoalRuntimeMessageKind; prefix: string; label: string }> = [
  { kind: "resumed", prefix: "The user resumed the goal. ", label: "Goal resumed" },
  { kind: "continuation", prefix: "Continue working toward the active thread goal.\n", label: "Continuing goal" },
  {
    kind: "objectiveUpdated",
    prefix: "The active thread goal objective was edited by the user.\n",
    label: "Goal updated",
  },
  { kind: "budgetLimit", prefix: "The active thread goal has reached its token budget.\n", label: "Goal budget reached" },
];

const statusPattern = /^The user set the goal status to ([\w-]+)\. Stop autonomous goal work and report this status\.$/u;

export function parseGoalRuntimeMessage(value: string): GoalRuntimeMessage | null {
  const text = value.replace(/\r\n/gu, "\n").trimStart();
  const status = statusPattern.exec(text.trim());
  if (status) {
    return { kind: "status", label: `Goal ${status[1].replace(/[_-]+/gu, " ")}` };
  }
  const match = prefixes.find(({ prefix }) => text.startsWith(prefix));
  if (!match) return null;
  const objective = /<objective>\n?([\s\S]*?)\n?<\/objective>/u.exec(text)?.[1]?.trim();
  return { kind: match.kind, label: match.label, ...(objective ? { objective } : {}) };
}

export function goalRuntimeMessageForMessage(
  message: Pick<ConversationMessage, "role" | "text" | "images"> | undefined,
): GoalRuntimeMessage | null {
  if (!message || (message.role !== "user" && message.role !== "system") || message.images?.length) return null;
  return parseGoalRuntimeMessage(message.text);
}
