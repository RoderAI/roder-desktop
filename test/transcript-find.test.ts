import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { Transcript } from "../src/components/transcript";
import {
  findTranscriptMatches,
  shouldInterceptTranscriptFind,
  stepTranscriptFindIndex,
  TranscriptFindBar,
} from "../src/components/transcript-find-bar";
import { buildTranscriptRows } from "../src/lib/transcript-rows";
import type { ConversationMessage } from "../src/types/roder";

function createMessage(
  id: string,
  role: "user" | "assistant" | "tool",
  text: string,
  extra: Partial<ConversationMessage> = {},
): ConversationMessage {
  return {
    id,
    role,
    text,
    status: "complete",
    ...extra,
  };
}

describe("TranscriptSearchMirror removal", () => {
  test("does not render transcript-search-mirror DOM duplication in Transcript", () => {
    const html = renderToStaticMarkup(
      React.createElement(Transcript, {
        messages: [
          createMessage("u-1", "user", "Check scrollback preservation in TerminalPanel"),
          createMessage("a-1", "assistant", "Updated terminal-panel.tsx to preserve scrollback."),
          createMessage("u-2", "user", "Verify virtualized find bar works"),
        ],
        followSignal: 0,
      }),
    );

    expect(html).not.toContain("transcript-search-mirror");
  });
});

describe("Transcript virtualized find helpers and UI", () => {
  test("counts case-insensitive matches across transcript rows with row index and per-row offsets", () => {
    const rows = buildTranscriptRows({
      messages: [
        createMessage("u-1", "user", "Alpha beta alpha"),
        createMessage("a-1", "assistant", "No match here"),
        createMessage("t-1", "tool", "Ran rg ALPHA", {
          toolCallId: "tc-1",
          toolName: "shell",
          toolStatus: "complete",
          toolSummary: "Ran rg ALPHA",
          toolInput: "rg alpha",
          toolOutput: "found alpha.ts",
        }),
      ],
    });

    expect(findTranscriptMatches(rows, "")).toEqual([]);
    const matches = findTranscriptMatches(rows, "alpha");
    expect(matches.length).toBeGreaterThanOrEqual(4);
    expect(matches[0]).toMatchObject({ rowIndex: 0, rowKey: "message:u-1", matchIndexInRow: 0, start: 0, length: 5 });
    expect(matches[1]).toMatchObject({ rowIndex: 0, rowKey: "message:u-1", matchIndexInRow: 1, start: 11, length: 5 });
    expect(matches.every((match) => match.rowIndex !== 1)).toBe(true);
    expect(matches.some((match) => match.rowIndex === 2)).toBe(true);
  });

  test("steps match indices forward and backward with wrap-around", () => {
    expect(stepTranscriptFindIndex(-1, 0, 1)).toBe(-1);
    expect(stepTranscriptFindIndex(-1, 4, 1)).toBe(0);
    expect(stepTranscriptFindIndex(-1, 4, -1)).toBe(3);
    expect(stepTranscriptFindIndex(0, 4, 1)).toBe(1);
    expect(stepTranscriptFindIndex(3, 4, 1)).toBe(0);
    expect(stepTranscriptFindIndex(0, 4, -1)).toBe(3);
  });

  test("does not intercept Cmd/Ctrl+F when focus is inside terminal or dialog", () => {
    expect(shouldInterceptTranscriptFind(null)).toBe(true);

    const OriginalElement = globalThis.Element;
    class FakeElement {
      private selectors: Set<string>;
      constructor(selectors: string[]) {
        this.selectors = new Set(selectors);
      }
      closest(selector: string): this | null {
        const parts = selector.split(",").map((s) => s.trim());
        return parts.some((part) => this.selectors.has(part)) ? this : null;
      }
    }
    globalThis.Element = FakeElement as unknown as typeof Element;
    try {
      expect(shouldInterceptTranscriptFind(new FakeElement([".xterm"]) as unknown as EventTarget)).toBe(false);
      expect(
        shouldInterceptTranscriptFind(new FakeElement(["[data-find-scope='terminal']"]) as unknown as EventTarget),
      ).toBe(false);
      expect(shouldInterceptTranscriptFind(new FakeElement(["[role='dialog']"]) as unknown as EventTarget)).toBe(false);
      expect(shouldInterceptTranscriptFind(new FakeElement(["main"]) as unknown as EventTarget)).toBe(true);
    } finally {
      globalThis.Element = OriginalElement;
    }
  });

  test("renders TranscriptFindBar with current/total counter and navigation controls", () => {
    const closedHtml = renderToStaticMarkup(
      React.createElement(TranscriptFindBar, {
        open: false,
        query: "alpha",
        matchCount: 5,
        activeMatchIndex: 1,
        onQueryChange: () => {},
        onNext: () => {},
        onPrevious: () => {},
        onClose: () => {},
      }),
    );
    expect(closedHtml).toBe("");

    const openHtml = renderToStaticMarkup(
      React.createElement(TranscriptFindBar, {
        open: true,
        query: "alpha",
        matchCount: 5,
        activeMatchIndex: 1,
        onQueryChange: () => {},
        onNext: () => {},
        onPrevious: () => {},
        onClose: () => {},
      }),
    );
    expect(openHtml).toContain('data-transcript-find-bar=""');
    expect(openHtml).toContain("2 / 5");
    expect(openHtml).toContain('aria-label="Find in thread"');
    expect(openHtml).toContain('aria-label="Previous match"');
    expect(openHtml).toContain('aria-label="Next match"');
    expect(openHtml).toContain('aria-label="Close find bar"');

    const emptyHtml = renderToStaticMarkup(
      React.createElement(TranscriptFindBar, {
        open: true,
        query: "nomatch",
        matchCount: 0,
        activeMatchIndex: -1,
        onQueryChange: () => {},
        onNext: () => {},
        onPrevious: () => {},
        onClose: () => {},
      }),
    );
    expect(emptyHtml).toContain("0 / 0");
  });
});
