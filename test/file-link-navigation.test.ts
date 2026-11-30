import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, test } from "vitest";
import {
  clearCachedOpenFilePanelEvent,
  consumePendingOpenFileForRoots,
  ensureModuleOpenFileListener,
  FilePanel,
  peekCachedOpenFilePanelEvent,
  resolveWorkspaceFilePath,
} from "../src/components/file-panel";
import { decorateHighlightedCodeHtml, FileViewer } from "../src/components/file-panel/file-viewer";
import {
  clearPendingOpenFileIntent,
  consumePendingOpenFileIntent,
  dispatchOpenFilePanel,
  parseFileLinkTarget,
  parseInlineCodeFileReference,
  peekPendingOpenFileIntent,
  RODER_OPEN_FILE_PANEL_EVENT,
  type OpenFilePanelEventDetail,
} from "../src/components/markdown-link";
import { MessageContent } from "../src/components/message-content";
import type { WorkspaceRoot } from "../src/types/roder";
import { workspaceFileMethods } from "./file-panel-fixtures";

const originalWindow = globalThis.window;

afterEach(() => {
  globalThis.window = originalWindow;
  clearPendingOpenFileIntent();
  clearCachedOpenFilePanelEvent();
});

describe("File link parsing", () => {
  test("parses file:// URLs with #L, #L-L, :line, and :line-endLine suffixes", () => {
    expect(parseFileLinkTarget("file:///Users/pz/w/app/src/foo.ts#L42")).toEqual({
      path: "/Users/pz/w/app/src/foo.ts",
      line: 42,
      displayTitle: "/Users/pz/w/app/src/foo.ts#L42",
    });
    expect(parseFileLinkTarget("file:///Users/pz/w/app/src/foo.ts#L42-L58")).toEqual({
      path: "/Users/pz/w/app/src/foo.ts",
      line: 42,
      endLine: 58,
      displayTitle: "/Users/pz/w/app/src/foo.ts#L42-L58",
    });
    expect(parseFileLinkTarget("file:///Users/pz/w/app/src/foo.ts:109")).toEqual({
      path: "/Users/pz/w/app/src/foo.ts",
      line: 109,
      displayTitle: "/Users/pz/w/app/src/foo.ts:109",
    });
    expect(parseFileLinkTarget("file:///Users/pz/w/app/src/foo.ts:109-159")).toEqual({
      path: "/Users/pz/w/app/src/foo.ts",
      line: 109,
      endLine: 159,
      displayTitle: "/Users/pz/w/app/src/foo.ts:109-159",
    });
    expect(parseFileLinkTarget("file:///Users/pz/my%20app/src/foo.ts:12:4")).toEqual({
      path: "/Users/pz/my app/src/foo.ts",
      line: 12,
      displayTitle: "/Users/pz/my app/src/foo.ts:12",
    });
  });

  test("parses relative and workspace path:line links while rejecting web and dangerous URLs", () => {
    expect(parseFileLinkTarget("src/components/terminal-panel.tsx:109")).toEqual({
      path: "src/components/terminal-panel.tsx",
      line: 109,
      displayTitle: "src/components/terminal-panel.tsx:109",
    });
    expect(parseFileLinkTarget("src/components/terminal-panel.tsx:109-159")).toEqual({
      path: "src/components/terminal-panel.tsx",
      line: 109,
      endLine: 159,
      displayTitle: "src/components/terminal-panel.tsx:109-159",
    });
    expect(parseFileLinkTarget("./package.json#L12")).toEqual({
      path: "./package.json",
      line: 12,
      displayTitle: "./package.json#L12",
    });
    expect(parseFileLinkTarget("package.json:12")).toEqual({
      path: "package.json",
      line: 12,
      displayTitle: "package.json:12",
    });

    expect(parseFileLinkTarget("https://example.com/src/foo.ts:42")).toBeNull();
    expect(parseFileLinkTarget("http://localhost:3000/foo.ts")).toBeNull();
    expect(parseFileLinkTarget("mailto:team@example.com")).toBeNull();
    expect(parseFileLinkTarget("javascript:alert(1)")).toBeNull();
    expect(parseFileLinkTarget("data:text/html,unsafe")).toBeNull();
    expect(parseFileLinkTarget("#section-heading")).toBeNull();
  });

  test("parses inline code file references only when they include a file extension and line number", () => {
    expect(parseInlineCodeFileReference("src/components/terminal-panel.tsx:109-159")).toEqual({
      path: "src/components/terminal-panel.tsx",
      line: 109,
      endLine: 159,
      displayTitle: "src/components/terminal-panel.tsx:109-159",
    });
    expect(parseInlineCodeFileReference("src/index.ts#L42")).toEqual({
      path: "src/index.ts",
      line: 42,
      displayTitle: "src/index.ts#L42",
    });
    expect(parseInlineCodeFileReference("$PATH")).toBeNull();
    expect(parseInlineCodeFileReference("12:30")).toBeNull();
    expect(parseInlineCodeFileReference("app-sidebar.tsx")).toBeNull();
  });
});

describe("MessageContent clickable file links", () => {
  test("renders file:// links and workspace path:line references as clickable buttons instead of dead code spans", () => {
    const html = renderToStaticMarkup(
      React.createElement(MessageContent, {
        text: [
          "Inspect [terminal-panel.tsx](file:///Users/pz/w/app/src/components/terminal-panel.tsx#L109-L159),",
          "[file-viewer.tsx](src/components/file-panel/file-viewer.tsx:42),",
          "and inline `src/components/transcript.tsx:88`.",
          "External [Docs](https://example.com/docs) stays external.",
        ].join(" "),
      }),
    );

    expect(html).toContain('data-file-link="true"');
    expect(html).toContain('data-file-link-path="/Users/pz/w/app/src/components/terminal-panel.tsx"');
    expect(html).toContain('data-file-link-line="109"');
    expect(html).toContain('data-file-link-end-line="159"');
    expect(html).toContain('data-file-link-path="src/components/file-panel/file-viewer.tsx"');
    expect(html).toContain('data-file-link-line="42"');
    expect(html).toContain('data-file-link-path="src/components/transcript.tsx"');
    expect(html).toContain('data-file-link-line="88"');
    expect(html).toContain('href="https://example.com/docs"');
    expect(html).toContain('data-streamdown="link"');
    expect(html).not.toContain('href="file:');
  });

  test("dispatches roder:open-file-panel and caches pending intent for freshly mounted FilePanel", () => {
    const dispatched: CustomEvent<OpenFilePanelEventDetail>[] = [];
    globalThis.window = {
      dispatchEvent: (event: Event) => {
        dispatched.push(event as CustomEvent<OpenFilePanelEventDetail>);
        return true;
      },
    } as unknown as Window & typeof globalThis;

    const intent = dispatchOpenFilePanel({
      path: "src/components/terminal-panel.tsx",
      line: 109,
      endLine: 159,
    });

    expect(dispatched).toHaveLength(1);
    expect(dispatched[0].type).toBe(RODER_OPEN_FILE_PANEL_EVENT);
    expect(dispatched[0].detail).toEqual({
      path: "src/components/terminal-panel.tsx",
      line: 109,
      endLine: 159,
    });

    const consumed = consumePendingOpenFileIntent();
    expect(consumed).toEqual(intent);
    expect(consumePendingOpenFileIntent()).toBeNull();
  });
});

describe("FilePanel path normalization and FileViewer line highlighting", () => {
  const roots: WorkspaceRoot[] = [
    { id: "root_main", name: "app", path: "/Users/pz/w/app" },
    { id: "root_pkg", name: "packages", path: "/Users/pz/w/app/packages" },
  ];

  test("normalizes absolute workspace paths, multi-root prefixes, and rejects out-of-workspace paths", () => {
    expect(resolveWorkspaceFilePath("/Users/pz/w/app/src/index.ts", roots)).toEqual({
      rootId: "root_main",
      relativePath: "src/index.ts",
      kind: "file",
    });
    expect(resolveWorkspaceFilePath("/Users/pz/w/app/packages/ui/button.tsx", roots)).toEqual({
      rootId: "root_pkg",
      relativePath: "ui/button.tsx",
      kind: "file",
    });
    expect(resolveWorkspaceFilePath("src/components/file-panel.tsx", roots)).toEqual({
      rootId: "root_main",
      relativePath: "src/components/file-panel.tsx",
      kind: "file",
    });
    expect(resolveWorkspaceFilePath("packages/ui/button.tsx", roots)).toEqual({
      rootId: "root_pkg",
      relativePath: "ui/button.tsx",
      kind: "file",
    });
    expect(resolveWorkspaceFilePath("/etc/passwd", roots)).toBeNull();
    expect(resolveWorkspaceFilePath("../../secret.txt", roots)).toBeNull();
  });

  test("FileViewer highlights target line range and decorates Shiki HTML lines", () => {
    const html = renderToStaticMarkup(
      React.createElement(FileViewer, {
        state: {
          status: "text",
          selection: { rootId: "root_main", relativePath: "src/demo.ts" },
          label: "app/src/demo.ts",
          content: { status: "text", text: "line 1\nline 2\nline 3\nline 4\nline 5", bytes: 34 },
          markdownViewMode: "source",
        },
        lineHighlight: { line: 2, endLine: 4, requestId: 1 },
        onMarkdownViewModeChange: () => {},
      }),
    );

    expect(html).toContain('data-file-line-range="L2-L4"');
    expect(html).toContain('data-line="1"');
    expect(html).toContain('data-line="2" data-highlighted="true"');
    expect(html).toContain('data-line="3" data-highlighted="true"');
    expect(html).toContain('data-line="4" data-highlighted="true"');
    expect(html).not.toContain('data-line="1" data-highlighted="true"');
    expect(html).not.toContain('data-line="5" data-highlighted="true"');

    const shikiSample =
      '<pre class="shiki"><code><span class="line">one</span>\n<span class="line">two</span>\n<span class="line">three</span></code></pre>';
    const decorated = decorateHighlightedCodeHtml(shikiSample, { line: 2, endLine: 2 });
    expect(decorated).toContain('<span class="line" data-line="1">one</span>');
    expect(decorated).toContain('<span class="line" data-line="2" data-highlighted="true"');
    expect(decorated).toContain('<span class="line" data-line="3">three</span>');
  });

  test("preserves raw roder:open-file-panel events across cold mount with empty roots until roots arrive", () => {
    const target = new EventTarget();
    globalThis.window = target as unknown as Window & typeof globalThis;
    ensureModuleOpenFileListener();

    window.dispatchEvent(
      new CustomEvent<OpenFilePanelEventDetail>(RODER_OPEN_FILE_PANEL_EVENT, {
        detail: { path: "file:///repo/src/app.ts", line: 3 },
      }),
    );

    expect(peekCachedOpenFilePanelEvent()).toMatchObject({ path: "file:///repo/src/app.ts", line: 3 });

    // Initial cold mount with empty roots must NOT drop the cached intent.
    const emptyMarkup = renderToStaticMarkup(
      React.createElement(FilePanel, {
        workspaceId: "ws-cold",
        roots: [],
        selectedRootId: "",
        appServerMethods: workspaceFileMethods,
      }),
    );
    expect(emptyMarkup).toContain("No workspace");
    expect(consumePendingOpenFileForRoots([])).toBeNull();
    expect(peekCachedOpenFilePanelEvent()).toMatchObject({ path: "file:///repo/src/app.ts", line: 3 });

    // Once workspace roots populate, the cached intent resolves to app.ts line 3 and clears caches.
    const roots: WorkspaceRoot[] = [{ id: "r1", name: "repo", path: "/repo" }];
    const resolved = consumePendingOpenFileForRoots(roots);
    expect(resolved).toEqual({
      indexedPath: { rootId: "r1", relativePath: "src/app.ts", kind: "file" },
      line: 3,
    });
    expect(peekCachedOpenFilePanelEvent()).toBeNull();
    expect(peekPendingOpenFileIntent()).toBeNull();

    const viewerHtml = renderToStaticMarkup(
      React.createElement(FileViewer, {
        state: {
          status: "text",
          selection: { rootId: resolved!.indexedPath.rootId, relativePath: resolved!.indexedPath.relativePath },
          label: "repo/src/app.ts",
          content: { status: "text", text: "const a = 1;\nconst b = 2;\nconst c = 3;\n", bytes: 39 },
          markdownViewMode: "source",
        },
        lineHighlight: { line: resolved!.line!, requestId: 1 },
        onMarkdownViewModeChange: () => {},
      }),
    );
    expect(viewerHtml).toContain('data-line="3" data-highlighted="true"');

    // Unresolvable intents are cleared once roots are non-empty so stale paths do not linger.
    window.dispatchEvent(
      new CustomEvent<OpenFilePanelEventDetail>(RODER_OPEN_FILE_PANEL_EVENT, {
        detail: { path: "file:///outside/secret.ts", line: 1 },
      }),
    );
    expect(consumePendingOpenFileForRoots(roots)).toBeNull();
    expect(peekCachedOpenFilePanelEvent()).toBeNull();
  });
});
