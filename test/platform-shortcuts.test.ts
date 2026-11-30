import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createApplicationMenuTemplate, isOpenCommandPaletteShortcutInput } from "../electron/main/shortcuts";
import { TopBar } from "../src/components/top-bar";
import { matchesShortcut, shortcutLabel } from "../src/lib/platform-shortcuts";

describe("platform-shortcuts", () => {
  it("formats macOS and Linux/Windows shortcut labels cleanly", () => {
    expect(shortcutLabel("darwin", "N")).toBe("⌘N");
    expect(shortcutLabel("linux", "N")).toBe("Ctrl+N");
    expect(shortcutLabel("win32", "N")).toBe("Ctrl+N");

    expect(shortcutLabel("darwin", "E", { mod: true, shift: true })).toBe("⇧⌘E");
    expect(shortcutLabel("linux", "E", { mod: true, shift: true })).toBe("Ctrl+Shift+E");

    expect(shortcutLabel("darwin", "A", { mod: true, shift: true, alt: true })).toBe("⌥⇧⌘A");
    expect(shortcutLabel("linux", "A", { mod: true, shift: true, alt: true })).toBe("Ctrl+Alt+Shift+A");

    expect(shortcutLabel("darwin", "1", { shift: true })).toBe("⇧1");
    expect(shortcutLabel("linux", "1", { shift: true })).toBe("Shift+1");
  });

  it("matches keyboard events according to platform modifier conventions", () => {
    const macEvent = { key: "k", code: "KeyK", metaKey: true, ctrlKey: false, shiftKey: false, altKey: false };
    const linuxEvent = { key: "k", code: "KeyK", metaKey: false, ctrlKey: true, shiftKey: false, altKey: false };

    expect(matchesShortcut(macEvent, "k", { mod: true }, "darwin")).toBe(true);
    expect(matchesShortcut(linuxEvent, "k", { mod: true }, "darwin")).toBe(false);
    expect(matchesShortcut(linuxEvent, "k", { mod: true }, "linux")).toBe(true);
    expect(matchesShortcut(macEvent, "k", { mod: true }, "linux")).toBe(false);
    expect(
      matchesShortcut(
        { key: "B", code: "KeyB", metaKey: false, ctrlKey: true, shiftKey: true, altKey: false },
        "b",
        { mod: true, shift: true },
        "linux",
      ),
    ).toBe(true);
  });

  it("recognizes Cmd/Ctrl+K in Electron shortcuts and application menu", () => {
    expect(
      isOpenCommandPaletteShortcutInput(
        {
          type: "keyDown",
          key: "k",
          code: "KeyK",
          meta: true,
          control: false,
          shift: false,
          alt: false,
        },
        "darwin",
      ),
    ).toBe(true);
    expect(
      isOpenCommandPaletteShortcutInput(
        {
          type: "keyDown",
          key: "k",
          code: "KeyK",
          meta: false,
          control: true,
          shift: false,
          alt: false,
        },
        "linux",
      ),
    ).toBe(true);

    const commands: string[] = [];
    const template = createApplicationMenuTemplate((command) => commands.push(command), "linux");
    const fileMenu = template.find((item) => item.label === "File");
    const paletteItem = (fileMenu?.submenu as Array<{ id?: string; accelerator?: string; click?: () => void }>)?.find(
      (item) => item.id === "command-palette",
    );
    expect(paletteItem?.accelerator).toBe("CommandOrControl+K");
    paletteItem?.click?.();
    expect(commands).toEqual(["openCommandPalette"]);
  });

  it("applies pr-44 only on Windows, renders menu bar on full-page routes, and renders interactive goal trigger", () => {
    const baseProps = {
      threads: [],
      folders: [],
      activeFolderPath: "/home/pz/project",
      status: { state: "ready" as const, binary: "roder" },
      workspacePanelOpen: false,
      workspacePanelToggleVisible: true,
      extensionSidebarVisible: false,
      sidebarOpen: true,
      placement: "window" as const,
      onNewProject: () => {},
      onNewThread: () => {},
      onOpenCommandPalette: () => {},
      onOpenFileSearch: () => {},
      onOpenSettings: () => {},
      onRestart: () => {},
      onToggleSidebar: () => {},
      onSelectFolder: () => {},
      onSelectThread: () => {},
      onToggleWorkspacePanelShell: () => {},
    };

    const linuxHtml = renderToStaticMarkup(
      React.createElement(TopBar, {
        ...baseProps,
        platform: "linux",
        goal: {
          threadId: "t1",
          objective: "Ship v0.1.31 cleanly",
          status: "active",
          tokensUsed: 0,
          timeUsedSeconds: 0,
          createdAt: "2026-11-30T00:00:00Z",
          updatedAt: "2026-11-30T00:00:00Z",
        },
      }),
    );
    expect(linuxHtml).not.toContain("pr-44");
    expect(linuxHtml).toContain("pr-3");
    expect(linuxHtml).toContain('aria-label="Goal: Ship v0.1.31 cleanly"');
    expect(linuxHtml).toContain("<button");

    const winHtml = renderToStaticMarkup(React.createElement(TopBar, { ...baseProps, platform: "win32" }));
    expect(winHtml).toContain("pr-44");

    const fullPageLinuxHtml = renderToStaticMarkup(
      React.createElement(TopBar, { ...baseProps, platform: "linux", pageTitle: "Roders" }),
    );
    expect(fullPageLinuxHtml).toContain('aria-label="Window menu"');
    expect(fullPageLinuxHtml).toContain(">Roders<");
  });
});
