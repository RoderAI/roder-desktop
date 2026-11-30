import { describe, expect, it } from "vitest";
import {
  defaultSelection,
  findPickerModels,
  pickerModels,
  selectPickerModel,
  setPickerFastMode,
} from "../src/stories/desktop/unified-picker/fixture";

describe("unified picker prototype", () => {
  it("keeps supported effort when switching to another harness", () => {
    const model = pickerModels.find(({ id }) => id === "codex-sol")!;

    expect(selectPickerModel(defaultSelection, model)).toEqual({ model, effort: "high", fastMode: false });
  });

  it("falls back to the new model's default when effort is unsupported", () => {
    const model = pickerModels.find(({ id }) => id === "claude-haiku")!;

    expect(selectPickerModel(defaultSelection, model)).toEqual({ model, effort: "low", fastMode: false });
  });

  it("supports picking a model and effort together without accepting unsupported effort", () => {
    const model = pickerModels.find(({ id }) => id === "codex-sol")!;

    expect(selectPickerModel(defaultSelection, model, "xhigh")).toEqual({ model, effort: "xhigh", fastMode: false });
    expect(selectPickerModel(defaultSelection, model, "none")).toEqual({ model, effort: "medium", fastMode: false });
  });

  it("keeps Fast mode independent of effort and clears it on unsupported models", () => {
    const sol = pickerModels.find(({ id }) => id === "codex-sol")!;
    const roderSol = pickerModels.find(({ id }) => id === "roder-sol")!;
    const fast = setPickerFastMode(defaultSelection, true);

    expect(fast).toEqual({ ...defaultSelection, fastMode: true });
    expect(selectPickerModel(fast, fast.model, "medium").fastMode).toBe(true);
    expect(selectPickerModel(fast, sol).fastMode).toBe(true);
    expect(setPickerFastMode(fast, false).fastMode).toBe(false);

    const unsupported = selectPickerModel(fast, roderSol);
    expect(unsupported.fastMode).toBe(false);
    expect(setPickerFastMode(unsupported, true).fastMode).toBe(false);
    expect(selectPickerModel(unsupported, sol).fastMode).toBe(false);
  });

  it("can disambiguate the same model name across harnesses", () => {
    expect(findPickerModels("gpt sol").map(({ id }) => id)).toEqual(["codex-sol", "roder-sol"]);
    expect(findPickerModels(" CODEX sol ").map(({ id }) => id)).toEqual(["codex-sol"]);
    expect(findPickerModels("sol", "roder").map(({ id }) => id)).toEqual(["roder-sol"]);
    expect(findPickerModels("nonexistent")).toEqual([]);
  });
});
