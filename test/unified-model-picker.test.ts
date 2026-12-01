import { describe, expect, it } from "vitest";
import type { ModelPickerGroup } from "../src/lib/model-picker";
import {
  FAST_MODE_SERVICE_TIER,
  buildHarnessCatalog,
  effortName,
  effortShortName,
  filterHarnessCatalog,
  isFastModeTier,
  supportsFastMode,
} from "../src/lib/unified-model-picker";
import type { RoderModel } from "../src/types/roder";

const sol: RoderModel = { id: "gpt-6.2-sol", name: "GPT-6.2 Sol", modelProvider: "openai" };
const kimi: RoderModel = { id: "kimi-k2.5", name: "Kimi K2.5", modelProvider: "moonshot" };
const opus: RoderModel = { id: "opus", name: "Opus 5.5", modelProvider: "claude-code", backend: "claude-code" };
const codexSol: RoderModel = { id: "gpt-6.2-sol", name: "GPT-6.2 Sol", modelProvider: "codex", backend: "codex" };

const groups: ModelPickerGroup[] = [
  {
    id: "auto-routing",
    label: "Auto routing",
    items: [
      {
        type: "auto",
        option: {
          id: "auto-balanced",
          label: "Auto",
          routerId: "router",
          baseline: { provider: "openai", model: "gpt-6.2-sol" },
        } as never,
      },
    ],
  },
  { id: "provider:openai", label: "OpenAI", items: [{ type: "model", model: sol }] },
  { id: "provider:moonshot", label: "Moonshot", items: [{ type: "model", model: kimi }] },
  {
    id: "other-connected-backends",
    label: "Other connected backends",
    items: [
      { type: "model", model: codexSol, targetBackend: "codex" },
      { type: "model", model: opus, targetBackend: "claude-code" },
    ],
  },
];

describe("buildHarnessCatalog", () => {
  it("groups every model under the harness that runs it, in harness order", () => {
    const catalog = buildHarnessCatalog(groups, "roder");

    expect(catalog.map((group) => group.harness)).toEqual(["roder", "claude-code", "codex"]);
    expect(catalog.map((group) => group.label)).toEqual(["Roder", "Claude Code", "Codex"]);
    expect(catalog[0].entries.map((entry) => entry.item.type)).toEqual(["auto", "model", "model"]);
    expect(catalog[1].entries.map((entry) => entry.harness)).toEqual(["claude-code"]);
  });

  it("files the active backend's own models under that backend", () => {
    const catalog = buildHarnessCatalog(
      [{ id: "provider:codex", label: "Codex", items: [{ type: "model", model: codexSol }] }],
      "codex",
    );

    expect(catalog).toHaveLength(1);
    expect(catalog[0]).toMatchObject({ harness: "codex", label: "Codex" });
  });

  it("gives the same model on two harnesses distinct keys", () => {
    const keys = buildHarnessCatalog(groups, "roder").flatMap((group) => group.entries.map((entry) => entry.key));

    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("filterHarnessCatalog", () => {
  const catalog = buildHarnessCatalog(groups, "roder");
  const names = (filtered: ReturnType<typeof filterHarnessCatalog>) =>
    filtered.flatMap((group) => group.entries.map((entry) => `${entry.harness}/${entry.key.split(":").at(-1)}`));

  it("matches every word against the model and harness names", () => {
    expect(names(filterHarnessCatalog(catalog, "gpt sol"))).toEqual(["roder/gpt-6.2-sol", "codex/gpt-6.2-sol"]);
    expect(names(filterHarnessCatalog(catalog, " CODEX sol "))).toEqual(["codex/gpt-6.2-sol"]);
  });

  it("limits results to one harness and drops empty groups", () => {
    const filtered = filterHarnessCatalog(catalog, "", "claude-code");

    expect(filtered.map((group) => group.harness)).toEqual(["claude-code"]);
    expect(filterHarnessCatalog(catalog, "no such model")).toEqual([]);
  });
});

describe("Fast mode", () => {
  it("is offered only where Roder forwards the priority service tier", () => {
    expect(supportsFastMode({ harness: "roder", item: { type: "model", model: sol } })).toBe(true);
    expect(
      supportsFastMode({ harness: "roder", item: { type: "model", model: { ...sol, modelProvider: "codex" } } }),
    ).toBe(true);
    expect(
      supportsFastMode({ harness: "roder", item: { type: "model", model: { ...sol, modelProvider: "OpenRouter" } } }),
    ).toBe(true);
    expect(supportsFastMode({ harness: "roder", item: { type: "model", model: kimi } })).toBe(false);
    expect(supportsFastMode({ harness: "codex", item: { type: "model", model: codexSol } })).toBe(false);
    expect(supportsFastMode({ harness: "claude-code", item: { type: "model", model: opus } })).toBe(false);
    expect(supportsFastMode({ harness: "roder", item: groups[0].items[0] })).toBe(false);
    expect(supportsFastMode(undefined)).toBe(false);
  });

  it("maps to and from the thread's service tier", () => {
    expect(FAST_MODE_SERVICE_TIER).toBe("priority");
    expect(isFastModeTier("priority")).toBe(true);
    expect(isFastModeTier("flex")).toBe(false);
    expect(isFastModeTier(null)).toBe(false);
    expect(isFastModeTier(undefined)).toBe(false);
  });
});

describe("effort names", () => {
  it("uses readable full and short names", () => {
    expect(effortName("xhigh")).toBe("Extra high");
    expect(effortName("none")).toBe("Off");
    expect(effortName("medium")).toBe("Medium");
    expect(effortShortName("medium")).toBe("Med");
    expect(effortShortName("xhigh")).toBe("xHigh");
    expect(effortShortName("max")).toBe("Max");
  });
});
