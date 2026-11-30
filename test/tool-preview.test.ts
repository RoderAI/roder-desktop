import { expect, test } from "vitest";
import { parsePatchFiles } from "@pierre/diffs";
import {
  normalizeApplyPatchPreview,
  normalizeUnifiedDiffPatch,
  normalizedToolPreview,
  splitUnifiedDiffFiles,
  summarizeApplyPatch,
} from "../src/lib/tool-preview";

test("normalizes apply_patch payloads into unified diffs", () => {
  expect(
    normalizeApplyPatchPreview(
      [
        "*** Begin Patch",
        "*** Update File: src/app.ts",
        "@@",
        "-old",
        "+new",
        "*** Add File: docs/intro.md",
        "+hello",
        "*** End Patch",
      ].join("\n"),
    ),
  ).toBe(
    [
      "diff --git a/src/app.ts b/src/app.ts",
      "--- a/src/app.ts",
      "+++ b/src/app.ts",
      "@@ -1,1 +1,1 @@",
      "-old",
      "+new",
      "diff --git a/docs/intro.md b/docs/intro.md",
      "--- /dev/null",
      "+++ b/docs/intro.md",
      "@@ -0,0 +1,1 @@",
      "+hello",
      "",
    ].join("\n"),
  );
});

test("normalizes bare apply_patch hunks with parseable line ranges", () => {
  const preview = normalizeApplyPatchPreview(
    [
      "*** Begin Patch",
      "*** Update File: src/app.ts",
      "@@",
      " old context",
      "-old",
      "+new",
      " next context",
      "*** End Patch",
    ].join("\n"),
  );

  expect(preview).toContain("@@ -1,3 +1,3 @@");
  expect(parsePatchFiles(preview ?? "")[0]?.files[0]?.hunks[0]?.hunkContent.length).toBeGreaterThan(0);
});

test("marks apply_patch previews as patch previews", () => {
  expect(normalizedToolPreview("apply_patch", "*** Begin Patch\n*** Update File: src/app.ts\n@@\n-old\n+new")).toEqual({
    kind: "patch",
    text: [
      "diff --git a/src/app.ts b/src/app.ts",
      "--- a/src/app.ts",
      "+++ b/src/app.ts",
      "@@ -1,1 +1,1 @@",
      "-old",
      "+new",
      "",
    ].join("\n"),
  });
});

test("summarizes apply_patch files and change counts", () => {
  expect(
    summarizeApplyPatch(
      [
        "*** Begin Patch",
        "*** Update File: src/app.ts",
        "@@",
        "-old",
        "+new",
        "+another",
        "*** Add File: docs/intro.md",
        "+hello",
        "*** End Patch",
      ].join("\n"),
    ),
  ).toEqual({ files: ["src/app.ts", "docs/intro.md"], additions: 3, deletions: 1 });
});

test("splits normalized apply_patch previews into one-file diffs", () => {
  const preview = normalizeApplyPatchPreview(
    [
      "*** Begin Patch",
      "*** Update File: src/app.ts",
      "@@",
      "-old",
      "+new",
      "*** Add File: docs/intro.md",
      "+hello",
      "*** End Patch",
    ].join("\n"),
  );

  expect(splitUnifiedDiffFiles(preview ?? "")).toEqual([
    [
      "diff --git a/src/app.ts b/src/app.ts",
      "--- a/src/app.ts",
      "+++ b/src/app.ts",
      "@@ -1,1 +1,1 @@",
      "-old",
      "+new",
      "",
    ].join("\n"),
    [
      "diff --git a/docs/intro.md b/docs/intro.md",
      "--- /dev/null",
      "+++ b/docs/intro.md",
      "@@ -0,0 +1,1 @@",
      "+hello",
      "",
    ].join("\n"),
  ]);
});

test("ignores malformed patch text when splitting unified diffs", () => {
  expect(splitUnifiedDiffFiles("not a patch\n+line\n")).toEqual([]);
});

test("normalizeUnifiedDiffPatch rewrites git mnemonic prefixes without mutating hunk bodies or /dev/null", () => {
  const mnemonicPatch = [
    "diff --git i/src/app.ts w/src/app.ts",
    "index 1111111..2222222 100644",
    "--- i/src/app.ts",
    "+++ w/src/app.ts",
    "@@ -1,3 +1,3 @@",
    " const header = 'keep';",
    "--- i/foo",
    "+++ w/bar",
    "diff --git c/old.ts o/old.ts",
    "--- c/old.ts",
    "+++ /dev/null",
    "@@ -1 +0,0 @@",
    "-gone",
    "diff --git i/new.ts w/new.ts",
    "--- /dev/null",
    "+++ w/new.ts",
    "@@ -0,0 +1 @@",
    "+added",
    "",
  ].join("\n");

  const normalized = normalizeUnifiedDiffPatch(mnemonicPatch);
  expect(normalized).toBe(
    [
      "diff --git a/src/app.ts b/src/app.ts",
      "index 1111111..2222222 100644",
      "--- a/src/app.ts",
      "+++ b/src/app.ts",
      "@@ -1,3 +1,3 @@",
      " const header = 'keep';",
      "--- i/foo",
      "+++ w/bar",
      "diff --git a/old.ts b/old.ts",
      "--- a/old.ts",
      "+++ /dev/null",
      "@@ -1 +0,0 @@",
      "-gone",
      "diff --git a/new.ts b/new.ts",
      "--- /dev/null",
      "+++ b/new.ts",
      "@@ -0,0 +1 @@",
      "+added",
      "",
    ].join("\n"),
  );

  // Parsed cleanly by @pierre/diffs after normalization and splitUnifiedDiffFiles.
  const parsed = parsePatchFiles(normalized);
  expect(parsed[0]?.files.map((file) => file.name)).toEqual(["src/app.ts", "old.ts", "new.ts"]);
  expect(splitUnifiedDiffFiles(mnemonicPatch)).toHaveLength(3);
  expect(splitUnifiedDiffFiles(mnemonicPatch)[0]).toContain("diff --git a/src/app.ts b/src/app.ts");
});

test("normalizeUnifiedDiffPatch leaves canonical a/ b/ patches unchanged", () => {
  const canonical = [
    "diff --git a/src/a.ts b/src/a.ts",
    "--- a/src/a.ts",
    "+++ b/src/a.ts",
    "@@ -1 +1 @@",
    "-a",
    "+b",
    "",
  ].join("\n");
  expect(normalizeUnifiedDiffPatch(canonical)).toBe(canonical);
});
