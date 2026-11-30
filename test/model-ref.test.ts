import { describe, expect, test } from "vitest";
import {
  BACKEND_IDS,
  formatModelRef,
  inferUpstreamProvider,
  modelRefFromModel,
  modelRefKey,
  parseModelRef,
} from "../src/lib/model-ref";

describe("canonical ModelRef utilities", () => {
  test("exports the canonical backend list", () => {
    expect(BACKEND_IDS).toEqual(["roder", "codex", "claude-code", "pi", "antigravity"]);
  });

  test("parses 3-part <backend>/<provider>/<model_id> references including nested slashes", () => {
    expect(parseModelRef("antigravity/google/gemini-2.5-pro")).toEqual({
      backend: "antigravity",
      provider: "google",
      modelId: "gemini-2.5-pro",
    });
    expect(parseModelRef("pi/anthropic/claude-sonnet-4-5")).toEqual({
      backend: "pi",
      provider: "anthropic",
      modelId: "claude-sonnet-4-5",
    });
    expect(parseModelRef("roder/openrouter/anthropic/claude-sonnet-4")).toEqual({
      backend: "roder",
      provider: "openrouter",
      modelId: "anthropic/claude-sonnet-4",
    });
    expect(parseModelRef("CODEX/openai/gpt-6.2-sol")).toEqual({
      backend: "codex",
      provider: "openai",
      modelId: "gpt-6.2-sol",
    });
  });

  test("rejects non-canonical or malformed model references", () => {
    expect(parseModelRef("")).toBeNull();
    expect(parseModelRef("gpt-5.5")).toBeNull();
    expect(parseModelRef("openai/gpt-5.5")).toBeNull();
    expect(parseModelRef("unknown-backend/openai/gpt-5.5")).toBeNull();
    expect(parseModelRef("roder//gpt-5.5")).toBeNull();
    expect(parseModelRef("roder/openai/")).toBeNull();
  });

  test("formats and keys canonical refs without double-prefixing Pi models", () => {
    expect(
      formatModelRef({
        id: "anthropic/claude-sonnet-4-5",
        rawId: "claude-sonnet-4-5",
        backend: "pi",
        modelProvider: "pi",
        upstreamProvider: "anthropic",
      }),
    ).toBe("pi/anthropic/claude-sonnet-4-5");

    expect(
      formatModelRef({
        id: "gemini-2.5-pro",
        backend: "antigravity",
        modelProvider: "antigravity",
        upstreamProvider: "google",
      }),
    ).toBe("antigravity/google/gemini-2.5-pro");

    expect(
      modelRefKey({
        backend: "Antigravity" as "antigravity",
        provider: "Google",
        modelId: "gemini-2.5-pro",
      }),
    ).toBe("antigravity/google/gemini-2.5-pro");
  });

  test("infers upstream providers for external backend models", () => {
    expect(inferUpstreamProvider("antigravity", "google", "gemini-2.5-pro")).toBe("google");
    expect(inferUpstreamProvider("antigravity", "antigravity", "gemini-3.1-pro")).toBe("google");
    expect(inferUpstreamProvider("antigravity", "antigravity", "claude-sonnet-4-5")).toBe("anthropic");
    expect(inferUpstreamProvider("codex", "codex", "gpt-6.2-sol")).toBe("openai");
    expect(inferUpstreamProvider("claude-code", "claude-code", "sonnet")).toBe("anthropic");
    expect(
      modelRefFromModel({
        id: "anthropic/claude-sonnet-4-5",
        backend: "pi",
        modelProvider: "pi",
      }),
    ).toEqual({
      backend: "pi",
      provider: "anthropic",
      modelId: "claude-sonnet-4-5",
    });
  });
});
