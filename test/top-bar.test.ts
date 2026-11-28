import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { TopBar } from "../src/components/top-bar";

test("content top bar moves the workspace panel button left when the extension sidebar is visible", () => {
  const html = renderTopBar({ extensionSidebarVisible: true });

  expect(html).toContain("right-14");
  expect(html).not.toContain("right-2");
});

test("content top bar keeps the workspace panel button at the default window edge without the extension sidebar", () => {
  const html = renderTopBar({ extensionSidebarVisible: false });

  expect(html).toContain("right-2");
  expect(html).toContain("z-[100]");
  expect(html).not.toContain("right-14");
});

test("content top bar hides the workspace panel toggle when the panel cannot fit", () => {
  const html = renderTopBar({ extensionSidebarVisible: false, workspacePanelToggleVisible: false });

  expect(html).not.toContain("Show workspace panel");
  expect(html).not.toContain("right-2");
});

test("content top bar keeps the sidebar toggle in the same position when toggled", () => {
  const openHtml = renderTopBar({ extensionSidebarVisible: false, sidebarOpen: true });
  const closedHtml = renderTopBar({ extensionSidebarVisible: false, sidebarOpen: false });

  expect(openHtml).toContain("fixed left-20 top-[11px]");
  expect(closedHtml).toContain("fixed left-20 top-[11px]");
});

test.each(["content", "window"] as const)(
  "the %s top bar shows a compact review action only when there are edits",
  (placement) => {
    const options = { extensionSidebarVisible: false, placement };
    expect(renderTopBar(options)).not.toContain("Review changes");
    const html = renderTopBar({
      ...options,
      reviewChanges: { label: "Edited 2 files", additions: 7, deletions: 3, onReview: () => {} },
    });
    expect(html).toContain('aria-label="Review changes: Edited 2 files"');
    expect(html).toContain("+7");
    expect(html).toContain("-3");
  },
);

function renderTopBar({
  extensionSidebarVisible,
  placement = "content",
  reviewChanges,
  sidebarOpen = false,
  workspacePanelToggleVisible = true,
}: {
  extensionSidebarVisible: boolean;
  placement?: React.ComponentProps<typeof TopBar>["placement"];
  reviewChanges?: React.ComponentProps<typeof TopBar>["reviewChanges"];
  sidebarOpen?: boolean;
  workspacePanelToggleVisible?: boolean;
}): string {
  return renderToStaticMarkup(
    React.createElement(TopBar, {
      threads: [],
      folders: [],
      activeFolderPath: "/Users/pz/project",
      status: { state: "ready", binary: "roder" },
      workspacePanelOpen: false,
      workspacePanelToggleVisible,
      extensionSidebarVisible,
      sidebarOpen,
      placement,
      reviewChanges,
      onNewProject: () => {},
      onNewThread: () => {},
      onOpenSettings: () => {},
      onRestart: () => {},
      onToggleSidebar: () => {},
      onSelectFolder: () => {},
      onSelectThread: () => {},
      onToggleWorkspacePanelShell: () => {},
    }),
  );
}
