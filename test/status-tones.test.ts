import { expect, test } from "vitest";
import { OWNER_HUES, STATUS_TONES, statusTone } from "../src/lib/status-tones";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/styles/status-tones.css", import.meta.url), "utf8");

test("status tones never use raw palette colors or dark pairs", () => {
  const raw = /(?:bg|text|ring|stroke|border)-(?:indigo|sky|violet|emerald|amber|red|teal|cyan|slate|green|blue)-\d/u;
  for (const classes of [...Object.values(STATUS_TONES), ...Object.values(OWNER_HUES)]) {
    for (const value of Object.values(classes)) {
      expect(value).not.toMatch(raw);
      expect(value).not.toContain("dark:");
    }
  }
});

test("every tone token used by a class is defined in light and dark css", () => {
  const tokens = new Set<string>();
  for (const classes of [...Object.values(STATUS_TONES), ...Object.values(OWNER_HUES)]) {
    for (const value of Object.values(classes)) {
      for (const match of value.matchAll(/(?:bg|text|ring|stroke)-((?:tone|owner)-[a-z-]+?)(?:\/\d+)?(?:\s|$)/gu)) {
        tokens.add(match[1]!);
      }
    }
  }
  expect(tokens.size).toBeGreaterThan(10);
  for (const token of tokens) {
    const declaration = new RegExp(`--color-${token}:`, "gu");
    expect(css.match(declaration)?.length ?? 0).toBeGreaterThanOrEqual(3);
  }
});

test("statusTone returns the shared class map", () => {
  expect(statusTone("success")).toBe(STATUS_TONES.success);
  expect(statusTone("warning").pill).toContain("ring-inset");
});
