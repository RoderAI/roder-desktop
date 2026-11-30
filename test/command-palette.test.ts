import { describe, expect, it } from "vitest";
import { COMMAND_PALETTE_SETTINGS_SECTIONS } from "../src/components/command-palette-dialog";
import { rightWorkspacePanelEntriesForThread } from "../src/components/right-workspace-panel-registry";

describe("command palette & workspace panel shortcuts", () => {
  it("excludes unbuilt placeholder settings sections from Command Palette", () => {
    const ids = COMMAND_PALETTE_SETTINGS_SECTIONS.map((section) => section.id);
    expect(ids).toContain("general");
    expect(ids).toContain("providers");
    expect(ids).toContain("models");
    expect(ids).toContain("mcp");
    expect(ids).toContain("usage");
    expect(ids).not.toContain("configuration");
    expect(ids).not.toContain("personalization");
    expect(ids).not.toContain("git");
  });

  it("populates OS-aware shortcut labels for right workspace panel entries", () => {
    const linuxEntries = rightWorkspacePanelEntriesForThread(null, "linux");
    const darwinEntries = rightWorkspacePanelEntriesForThread(null, "darwin");

    const byId = (entries: typeof linuxEntries) => Object.fromEntries(entries.map((entry) => [entry.id, entry]));

    expect(byId(linuxEntries).files.shortcutLabel).toBe("Ctrl+Shift+E");
    expect(byId(linuxEntries).review.shortcutLabel).toBe("Ctrl+Shift+G");
    expect(byId(linuxEntries).terminal.shortcutLabel).toBe("Ctrl+J");
    expect(byId(linuxEntries).subagents.shortcutLabel).toBe("Ctrl+Shift+S");

    expect(byId(darwinEntries).files.shortcutLabel).toBe("⇧⌘E");
    expect(byId(darwinEntries).review.shortcutLabel).toBe("⇧⌘G");
    expect(byId(darwinEntries).terminal.shortcutLabel).toBe("⌘J");
    expect(byId(darwinEntries).subagents.shortcutLabel).toBe("⇧⌘S");
  });
});
