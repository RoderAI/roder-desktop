import { describe, expect, it } from "vitest";
import { piSessionRows, type PiSessionEntry } from "../src/lib/pi-session-tree";

const entry = (id: string, parentId: string | null): PiSessionEntry => ({ id, parentId, kind: "message" });
const label = (id: string, targetId: string, value: string | null): PiSessionEntry => ({
  id,
  parentId: targetId,
  kind: "label",
  labelUpdate: { targetId, label: value },
});

describe("Pi session tree", () => {
  it("groups an interleaved history by parent in stable sibling order and marks only the active path", () => {
    const entries = [
      entry("root", null),
      entry("older-branch", "root"),
      entry("current-branch", "root"),
      entry("older-child", "older-branch"),
      entry("current-leaf", "current-branch"),
    ];
    const rows = piSessionRows({ entries, leafId: "current-leaf", nextCursor: null });
    expect(rows.map(({ entry, branchDepth, active }) => [entry.id, branchDepth, active])).toEqual([
      ["root", 0, true],
      ["older-branch", 1, false],
      ["older-child", 1, false],
      ["current-branch", 1, true],
      ["current-leaf", 1, true],
    ]);
  });

  it("leaves room to show forks after a long linear history", () => {
    const entries = Array.from({ length: 1_000 }, (_, i) => entry(`entry-${i}`, i ? `entry-${i - 1}` : null));
    const leafId = "active-leaf";
    entries.push(entry("abandoned-leaf", "entry-999"), entry(leafId, "entry-999"));
    const rows = piSessionRows({ entries, leafId, nextCursor: null });
    expect(rows.slice(-3).map(({ branchDepth, active }) => [branchDepth, active])).toEqual([
      [0, true],
      [1, false],
      [1, true],
    ]);
  });

  it("does not guess the active branch before the leaf page is loaded", () => {
    const entries = [entry("root", null), entry("branch", "root")];
    const firstPage = { entries, leafId: "leaf", nextCursor: "branch" };
    expect(piSessionRows(firstPage).some((row) => row.active)).toBe(false);
    const rows = piSessionRows({ ...firstPage, entries: [...entries, entry("leaf", "branch")], nextCursor: null });
    expect(rows.every((row) => row.active)).toBe(true);
  });

  it("applies label updates in saved order, including clears from a later page", () => {
    const entries = [entry("root", null), label("label-1", "root", "Initial")];
    expect(piSessionRows({ entries, leafId: null, nextCursor: "label-1" })[0].label).toBe("Initial");
    const finalEntries = [...entries, label("label-2", "root", "Renamed"), label("label-3", "root", null)];
    expect(piSessionRows({ entries: finalEntries, leafId: null, nextCursor: null })[0].label).toBeNull();
  });

  it("shows missing-parent and cyclic records once rather than dropping them or looping", () => {
    const entries = [entry("orphan", "missing"), entry("a", "b"), entry("b", "a"), entry("a", "b")];
    const rows = piSessionRows({ entries, leafId: "b", nextCursor: null });
    expect(rows.map(({ entry, active }) => [entry.id, active])).toEqual([
      ["orphan", false],
      ["a", true],
      ["b", true],
    ]);
  });
});
