import { describe, expect, it, vi } from "vitest";
import { generateSessionTitle } from "../electron/threads/session-titles";
import { resolveUtilityModel, utilityModels } from "../src/lib/utility-model";
import { openingMessagePreviews, withRoderThreadTitle } from "../src/lib/roder-thread-titles";

const opus = { id: "claude-opus", name: "Claude Opus", modelProvider: "anthropic" };
const haiku = { id: "claude-haiku", name: "Claude Haiku", modelProvider: "anthropic" };
const deepseekChat = { id: "deepseek-chat", name: "DeepSeek Chat", modelProvider: "deepseek" };

describe("utility model", () => {
  it("prefers a lightweight model from the conversation provider, never falling back to a flagship", () => {
    expect(resolveUtilityModel([opus, haiku, deepseekChat], "auto", "anthropic")).toBe(haiku);
    expect(resolveUtilityModel([opus, haiku, deepseekChat], "auto", "other")).toBe(haiku);
    expect(resolveUtilityModel([opus], "auto", "anthropic")).toBeUndefined();
  });

  it("honors explicit picks and Off, without silently switching a missing model", () => {
    expect(resolveUtilityModel([opus, haiku, deepseekChat], "deepseek:deepseek-chat", "anthropic")).toBe(deepseekChat);
    expect(resolveUtilityModel([haiku], "deepseek:deepseek-chat", "anthropic")).toBeUndefined();
    expect(resolveUtilityModel([haiku], "off")).toBeUndefined();
    expect(utilityModels([{ ...haiku, modelProvider: "claude-code" }, haiku])).toEqual([haiku]);
  });
});

describe("session titles", () => {
  it("sends only bounded text to the selected utility model and retrieves a completed title", async () => {
    const request = vi.fn<(method: string, params: unknown) => Promise<unknown>>(async (method) => {
      if (method === "tasks/submit") return { task: { task_id: "title-task", state: "queued" } };
      return {
        task: { state: "completed" },
        logs: [{ stream: "stdout", chunk: '"Fix sidebar session titles"' }],
      };
    });
    expect(
      await generateSessionTitle(
        request,
        {
          prompt: "fix the sidebar titles ".repeat(1_000),
          model: haiku.id,
          provider: haiku.modelProvider,
        },
        async () => {},
      ),
    ).toBe("Fix sidebar session titles");
    expect(request).toHaveBeenNthCalledWith(1, "tasks/submit", {
      executor_id: "desktop-session-title",
      input: { prompt: expect.any(String), provider: "anthropic", model: "claude-haiku" },
    });
    const params = request.mock.calls[0][1] as { input: { prompt: string } };
    expect(params.input.prompt.length).toBeLessThanOrEqual(2_000);
    expect(request).toHaveBeenNthCalledWith(2, "tasks/get", { task_id: "title-task" });
  });

  it("falls back when the task fails or the backend does not support it", async () => {
    const input = { prompt: "Fix sidebar", model: haiku.id, provider: haiku.modelProvider };
    const request = async () => ({ task: { task_id: "t", state: "failed" } });
    expect(await generateSessionTitle(request, input, async () => {})).toBeNull();
    expect(
      await generateSessionTitle(async () => {
        throw new Error("unknown executor");
      }, input),
    ).toBeNull();
  });

  it("replaces the prompt preview but preserves manual and Roder names", () => {
    const prompt = "pls fix the sidebar titles\n\n".repeat(6);
    const openingPreviews = openingMessagePreviews(prompt, "pls fix the sidebar titles");
    const thread = { id: "thread", preview: openingPreviews[0], name: openingPreviews[0] };
    const generated = { title: "Fix sidebar titles", openingPreviews };
    expect(withRoderThreadTitle(thread, null, generated).name).toBe("Fix sidebar titles");
    const manual = { ...thread, name: "My saved name", preview: "My saved name" };
    expect(withRoderThreadTitle(manual, null, generated)).toBe(manual);
    expect(
      withRoderThreadTitle(
        thread,
        {
          threads: { thread: { role: "roder", title: "Project coordinator" } },
          issues: {},
        },
        generated,
      ).name,
    ).toBe("Project coordinator");
  });
});
