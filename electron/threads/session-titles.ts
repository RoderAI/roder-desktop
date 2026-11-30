import { setTimeout as delay } from "node:timers/promises";
import type { TaskHandle, TasksGetResult } from "../../src/types/roder";

const EXECUTOR_ID = "desktop-session-title";
const MAX_PROMPT = 2_000;
const MAX_TITLE = 72;

export async function generateSessionTitle(
  request: (method: string, params: unknown) => Promise<unknown>,
  input: unknown,
  wait: (ms: number) => Promise<void> = delay,
): Promise<string | null> {
  if (!input || typeof input !== "object") return null;
  const { prompt, provider, model } = input as Record<string, unknown>;
  if (typeof prompt !== "string" || typeof provider !== "string" || typeof model !== "string") return null;
  const excerpt = prompt.trim().slice(0, MAX_PROMPT);
  if (!excerpt || !provider || !model || provider.length > 128 || model.length > 256) return null;

  try {
    const { task } = (await request("tasks/submit", {
      executor_id: EXECUTOR_ID,
      input: { prompt: excerpt, provider, model },
    })) as { task: TaskHandle };
    let state = task.state;
    for (let poll = 0; poll < 24 && (state === "queued" || state === "running" || state === "completed"); poll++) {
      if (state !== "completed") await wait(750);
      const result = (await request("tasks/get", { task_id: task.task_id })) as TasksGetResult;
      state = result.task.state;
      if (state === "completed") {
        const text = result.logs.filter((log) => log.stream === "stdout").map((log) => log.chunk).join("");
        const title = text.trim().replace(/^(?:title:\s*|["“`])|["”`]+$/gi, "").trim();
        if (!title || /[\r\n]/.test(title) || title.length > MAX_TITLE) return null;
        return title;
      }
    }
  } catch {
    // Older harness binaries and provider failures leave the prompt preview intact.
  }
  return null;
}
