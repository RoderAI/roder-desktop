import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import { formatMarkdownShellBlockForChat, MarkdownShellBlock } from "../src/components/markdown-shell-block";
import {
  addWorkspaceTerminalTab,
  applyTerminalAppearanceOptions,
  closeWorkspaceTerminalTab,
  createInitialWorkspaceTerminalTabs,
  createTerminalOptions,
  restartWorkspaceTerminalTab,
  shouldShowTerminalRestartButton,
  TERMINAL_LINE_HEIGHT,
  TerminalPanel,
} from "../src/components/terminal-panel";
import {
  dispatchComposerAppend,
  extractTerminalChatSnippet,
  findTerminalBufferMatches,
  RODER_COMPOSER_APPEND_EVENT,
  stepTerminalMatchIndex,
  TerminalSearchBar,
  type TerminalBufferLike,
} from "../src/components/terminal/terminal-search-bar";
import type { ActiveRemoteWorkspace } from "../src/lib/cloud-machines";
import type { TerminalThemeSettings } from "../src/stores/theme-store";

const defaultTerminalThemeSettings: TerminalThemeSettings = {
  presetId: "catppuccin-mocha",
  customJson: "",
};

const originalWindow = globalThis.window;

afterEach(() => {
  globalThis.window = originalWindow;
});

function createMockBuffer(lines: string[]): TerminalBufferLike {
  return {
    length: lines.length,
    getLine: (y) => (y >= 0 && y < lines.length ? { translateToString: () => lines[y] } : undefined),
  };
}

describe("TerminalPanel options and scrollback preservation", () => {
  test("creates xterm options with lineHeight 1.2", () => {
    const options = createTerminalOptions({
      codeFont: "JetBrains Mono",
      codeFontSize: 13,
      terminalThemeSettings: defaultTerminalThemeSettings,
    });
    expect(TERMINAL_LINE_HEIGHT).toBe(1.2);
    expect(options.lineHeight).toBe(1.2);
    expect(options.fontFamily).toBe("JetBrains Mono");
    expect(options.fontSize).toBe(13);
    expect(options.theme).toBeDefined();
  });

  test("applies font and theme changes in-place without disposing or clearing scrollback", () => {
    const dispose = vi.fn<() => void>();
    const scrollback = ["$ pnpm test", "PASS test/a.test.ts", "PASS test/b.test.ts"];
    const terminal = {
      options: createTerminalOptions({
        codeFont: "Menlo",
        codeFontSize: 12,
        terminalThemeSettings: defaultTerminalThemeSettings,
      }),
      buffer: { active: createMockBuffer(scrollback) },
      dispose,
    };

    applyTerminalAppearanceOptions(terminal, {
      codeFont: "Fira Code",
      codeFontSize: 15,
      terminalThemeSettings: { presetId: "tokyo-night-storm", customJson: "" },
    });

    expect(dispose).not.toHaveBeenCalled();
    expect(terminal.options.fontFamily).toBe("Fira Code");
    expect(terminal.options.fontSize).toBe(15);
    expect(terminal.buffer.active.length).toBe(3);
    expect(terminal.buffer.active.getLine(1)?.translateToString(true)).toBe("PASS test/a.test.ts");
  });

  test("shows Restart button for exited local shells and remote workspaces, not active local shells", () => {
    const remote: ActiveRemoteWorkspace = {
      workspaceId: "remote:ws-1",
      providerId: "modal",
      targetName: "devbox",
      workspacePath: "/work",
      label: "devbox",
    };

    expect(
      shouldShowTerminalRestartButton({ remoteWorkspace: null, exitCode: null, connectionState: "connected" }),
    ).toBe(false);
    expect(shouldShowTerminalRestartButton({ remoteWorkspace: null, exitCode: 0, connectionState: "connected" })).toBe(
      true,
    );
    expect(
      shouldShowTerminalRestartButton({ remoteWorkspace: null, exitCode: 130, connectionState: "connected" }),
    ).toBe(true);
    expect(shouldShowTerminalRestartButton({ remoteWorkspace: null, exitCode: null, connectionState: "error" })).toBe(
      true,
    );
    expect(
      shouldShowTerminalRestartButton({ remoteWorkspace: remote, exitCode: null, connectionState: "connected" }),
    ).toBe(true);
  });

  test("renders terminal header with tabs, new-tab button, search, and Add to chat", () => {
    const html = renderToStaticMarkup(React.createElement(TerminalPanel, { cwd: "/workspace/app" }));
    expect(html).toContain('role="tablist"');
    expect(html).toContain("Shell 1");
    expect(html).toContain('aria-label="New terminal tab"');
    expect(html).toContain('aria-label="Find in terminal"');
    expect(html).toContain("Add to chat");
  });
});

describe("Multi-tab terminal state helpers", () => {
  test("creates, switches, closes, and restarts tabs per workspace", () => {
    const initial = createInitialWorkspaceTerminalTabs("local:/project");
    expect(initial.tabs).toHaveLength(1);
    expect(initial.tabs[0]).toMatchObject({ id: "tab-1", sessionId: "local:/project", label: "Shell 1" });

    const withTwo = addWorkspaceTerminalTab(initial, "local:/project");
    expect(withTwo.tabs).toHaveLength(2);
    expect(withTwo.activeTabId).toBe("tab-2");
    expect(withTwo.tabs[1]).toMatchObject({ id: "tab-2", sessionId: "local:/project:tab-2", label: "Shell 2" });

    const withThree = addWorkspaceTerminalTab(withTwo, "local:/project");
    expect(withThree.tabs).toHaveLength(3);
    expect(withThree.activeTabId).toBe("tab-3");

    const restarted = restartWorkspaceTerminalTab(withThree, "tab-2");
    expect(restarted.tabs.find((t) => t.id === "tab-2")?.reconnectGeneration).toBe(1);
    expect(restarted.tabs.find((t) => t.id === "tab-1")?.reconnectGeneration).toBe(0);

    const closedActive = closeWorkspaceTerminalTab(restarted, "tab-3");
    expect(closedActive.closedSessionId).toBe("local:/project:tab-3");
    expect(closedActive.nextState.tabs.map((t) => t.id)).toEqual(["tab-1", "tab-2"]);
    expect(closedActive.nextState.activeTabId).toBe("tab-2");

    const closedSecond = closeWorkspaceTerminalTab(closedActive.nextState, "tab-2");
    expect(closedSecond.closedSessionId).toBe("local:/project:tab-2");
    expect(closedSecond.nextState.tabs.map((t) => t.id)).toEqual(["tab-1"]);

    const cannotCloseLast = closeWorkspaceTerminalTab(closedSecond.nextState, "tab-1");
    expect(cannotCloseLast.closedSessionId).toBeNull();
    expect(cannotCloseLast.nextState.tabs).toHaveLength(1);
  });
});

describe("Terminal buffer search", () => {
  test("finds case-insensitive matches across rows and multiple matches per row", () => {
    const buffer = createMockBuffer([
      "Error: failed to build",
      "warning: deprecated",
      "error in foo.ts and ERROR in bar.ts",
    ]);

    expect(findTerminalBufferMatches(buffer, "")).toEqual([]);
    expect(findTerminalBufferMatches(buffer, "error")).toEqual([
      { row: 0, col: 0, length: 5 },
      { row: 2, col: 0, length: 5 },
      { row: 2, col: 20, length: 5 },
    ]);
  });

  test("steps match index forward and backward with wrap-around", () => {
    expect(stepTerminalMatchIndex(-1, 0, 1)).toBe(-1);
    expect(stepTerminalMatchIndex(-1, 3, 1)).toBe(0);
    expect(stepTerminalMatchIndex(-1, 3, -1)).toBe(2);
    expect(stepTerminalMatchIndex(0, 3, 1)).toBe(1);
    expect(stepTerminalMatchIndex(2, 3, 1)).toBe(0);
    expect(stepTerminalMatchIndex(0, 3, -1)).toBe(2);
  });

  test("renders TerminalSearchBar with match counter when open and nothing when closed", () => {
    const closedHtml = renderToStaticMarkup(
      React.createElement(TerminalSearchBar, {
        open: false,
        query: "err",
        matchCount: 3,
        activeMatchIndex: 0,
        onQueryChange: () => {},
        onNext: () => {},
        onPrevious: () => {},
        onClose: () => {},
      }),
    );
    expect(closedHtml).toBe("");

    const openHtml = renderToStaticMarkup(
      React.createElement(TerminalSearchBar, {
        open: true,
        query: "err",
        matchCount: 3,
        activeMatchIndex: 1,
        onQueryChange: () => {},
        onNext: () => {},
        onPrevious: () => {},
        onClose: () => {},
      }),
    );
    expect(openHtml).toContain("2 / 3");
    expect(openHtml).toContain('aria-label="Find in terminal"');
    expect(openHtml).toContain('aria-label="Next terminal match"');
    expect(openHtml).toContain('aria-label="Previous terminal match"');
  });
});

describe("Add to chat from TerminalPanel and MarkdownShellBlock", () => {
  test("uses terminal selection when present, else last 40 non-empty buffer lines", () => {
    const selectedSnippet = extractTerminalChatSnippet({
      getSelection: () => "  npm ERR! code ELIFECYCLE  ",
      buffer: { active: createMockBuffer(["ignored line"]) },
    });
    expect(selectedSnippet).toBe("```\nnpm ERR! code ELIFECYCLE\n```");

    const manyLines = Array.from({ length: 55 }, (_, i) => `line-${i + 1}`);
    manyLines.push("", "   ");
    const fallbackSnippet = extractTerminalChatSnippet({
      getSelection: () => "   ",
      buffer: { active: createMockBuffer(manyLines) },
    });
    expect(fallbackSnippet).toContain("line-16");
    expect(fallbackSnippet).toContain("line-55");
    expect(fallbackSnippet).not.toContain("line-15\n");
  });

  test("dispatches roder:composer-append custom event", () => {
    const dispatched: CustomEvent<{ text: string }>[] = [];
    globalThis.window = {
      dispatchEvent: (event: Event) => {
        dispatched.push(event as CustomEvent<{ text: string }>);
        return true;
      },
    } as unknown as Window & typeof globalThis;

    expect(dispatchComposerAppend("```\nhello\n```")).toBe(true);
    expect(dispatched).toHaveLength(1);
    expect(dispatched[0].type).toBe(RODER_COMPOSER_APPEND_EVENT);
    expect(dispatched[0].detail).toEqual({ text: "```\nhello\n```" });
  });

  test("MarkdownShellBlock renders Add to chat and formats command + output", () => {
    const html = renderToStaticMarkup(
      React.createElement(MarkdownShellBlock, {
        code: "pnpm test",
        language: "bash",
        isIncomplete: false,
      }),
    );
    expect(html).toContain('aria-label="Add to chat"');

    const formatted = formatMarkdownShellBlockForChat({
      language: "bash",
      code: "pnpm test\n",
      result: { stdout: "1 passed\n", stderr: "", exitCode: 0 },
    });
    expect(formatted).toContain("```bash\npnpm test\n```");
    expect(formatted).toContain("Exit status: 0");
    expect(formatted).toContain("```\n1 passed\n```");
  });
});
