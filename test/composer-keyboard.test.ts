import { expect, test } from "vitest";
import { isComposerSubmitKey } from "../src/lib/composer-keyboard";

test("submits only on non-composing enter without shift", () => {
  expect(isComposerSubmitKey({ key: "Enter", shiftKey: false })).toBe(true);
  expect(isComposerSubmitKey({ key: "Enter", shiftKey: true })).toBe(false);
  expect(isComposerSubmitKey({ key: "a", shiftKey: false })).toBe(false);
  expect(isComposerSubmitKey({ key: "Enter", shiftKey: false, isComposing: true })).toBe(false);
  expect(isComposerSubmitKey({ key: "Enter", shiftKey: false, nativeEvent: { isComposing: true } })).toBe(false);
});

test("Shift+Enter submits the alternate action only when allowed, without hijacking IME", () => {
  const shifted = { key: "Enter", shiftKey: true };
  expect(isComposerSubmitKey(shifted, true)).toBe(true);
  expect(isComposerSubmitKey({ ...shifted, isComposing: true }, true)).toBe(false);
  expect(isComposerSubmitKey({ ...shifted, altKey: true }, true)).toBe(false);
});
