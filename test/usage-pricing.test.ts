import { expect, test } from "vitest";
import { modelNameCandidates, UsagePricing, type UsagePricingSnapshot } from "../electron/usage/pricing";

const snapshot: UsagePricingSnapshot = {
  source: "test",
  fetchedAt: "2026-11-01T00:00:00.000Z",
  models: [
    {
      id: "anthropic/claude-sonnet-4.5",
      pricing: {
        prompt: "0.000003",
        completion: "0.000015",
        input_cache_read: "0.0000003",
        input_cache_write: "0.00000375",
      },
    },
    { id: "anthropic/claude-sonnet-4.5:batch", pricing: { prompt: "0.0000015", completion: "0.0000075" } },
    { id: "~anthropic/claude-sonnet-latest", pricing: { prompt: "0.000009", completion: "0.000009" } },
    { id: "anthropic/claude-3.5-haiku", pricing: { prompt: "0.0000008", completion: "0.000004" } },
    {
      id: "openai/gpt-5.1-codex",
      pricing: { prompt: "0.000001", completion: "0.00001", input_cache_read: "0.0000001" },
    },
    { id: "vendor-a/shared-name", pricing: { prompt: "0.000001", completion: "0.000001" } },
    { id: "vendor-b/shared-name", pricing: { prompt: "0.000002", completion: "0.000002" } },
    { id: "openrouter/auto", pricing: { prompt: "-1", completion: "-1" } },
  ],
};
const none = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 };
const million = 1_000_000;

test("logged model names map to catalog ids", () => {
  expect(modelNameCandidates("claude-sonnet-4-5-20250929")).toContain("claude-sonnet-4.5");
  expect(modelNameCandidates("claude-opus-4-7[1m]")).toContain("claude-opus-4.7");
  expect(modelNameCandidates("claude-3-5-haiku-20241022")).toContain("claude-3.5-haiku");
  expect(modelNameCandidates("unknown")).toEqual([]);
});

test("each token category is charged at its own rate", () => {
  const pricing = new UsagePricing(snapshot);
  const cost = (tokens: Partial<typeof none>) => pricing.estimate("claude-sonnet-4-5-20250929", { ...none, ...tokens });
  expect(cost({ inputTokens: million })).toBeCloseTo(3);
  expect(cost({ outputTokens: million })).toBeCloseTo(15);
  expect(cost({ cacheReadTokens: million })).toBeCloseTo(0.3);
  expect(cost({ cacheWriteTokens: million })).toBeCloseTo(3.75);
  // Reasoning is output the model produced, and is billed as output.
  expect(cost({ reasoningTokens: million })).toBeCloseTo(15);
});

test("a model without a cache rate charges cached input as input", () => {
  const pricing = new UsagePricing(snapshot);
  expect(pricing.estimate("claude-3-5-haiku-20241022", { ...none, cacheReadTokens: million })).toBeCloseTo(0.8);
  expect(pricing.estimate("gpt-5.1-codex", { ...none, cacheReadTokens: million })).toBeCloseTo(0.1);
});

test("unknown, ambiguous and dynamically priced models have no estimate", () => {
  const pricing = new UsagePricing(snapshot);
  const tokens = { ...none, inputTokens: million };
  expect(pricing.estimate("made-up-model-9", tokens)).toBeNull();
  expect(pricing.estimate("shared-name", tokens)).toBeNull();
  expect(pricing.estimate("vendor-b/shared-name", tokens)).toBeCloseTo(2);
  expect(pricing.estimate("auto", tokens)).toBeNull();
  expect(pricing.estimate("unknown", tokens)).toBeNull();
});

test("a name the catalog lacks uses the closest listed name that it extends", () => {
  const pricing = new UsagePricing(snapshot);
  const tokens = { ...none, inputTokens: million };
  // gpt-5.1-codex-max is not listed; gpt-5.1-codex is.
  expect(pricing.estimate("gpt-5.1-codex-max", tokens)).toBeCloseTo(1);
  expect(pricing.estimate("claude-sonnet-4.5-thinking", tokens)).toBeCloseTo(3);
});

test("the bundled snapshot prices the models the harnesses log", () => {
  const pricing = new UsagePricing();
  const tokens = { ...none, inputTokens: million };
  for (const model of [
    "claude-sonnet-4-5-20250929",
    "claude-opus-4-7",
    "claude-opus-5-5",
    "claude-fable-5-2",
    "claude-haiku-4-5-20251001",
    "gpt-5.1-codex",
    "gpt-6.2-astra",
  ]) {
    expect([model, (pricing.estimate(model, tokens) ?? 0) > 0]).toEqual([model, true]);
  }
});
