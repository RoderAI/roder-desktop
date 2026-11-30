import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";

const designSnapshotLayout = vi.fn<
  (
    workspaceId: string,
    rootId: string,
  ) => Promise<{
    nodes: Array<{ id: string; name: string; type: string; problems: string[] }>;
  }>
>();

vi.mock("../src/lib/roder-ipc", () => ({
  roderIpc: {
    designSnapshotLayout: (workspaceId: string, rootId: string) => designSnapshotLayout(workspaceId, rootId),
  },
}));

const { isMethodNotFoundError, readLayoutDiagnostics } =
  await import("../src/components/design-canvas/design-canvas-helpers");
const { DesignDiagnosticsPanel } = await import("../src/components/design-canvas/design-inspector-diagnostics");

beforeEach(() => {
  designSnapshotLayout.mockReset();
});

test("returns unsupported without calling the server when the method is not advertised", async () => {
  const result = await readLayoutDiagnostics(false, "ws", "root");
  expect(result.status).toBe("unsupported");
  expect(designSnapshotLayout).not.toHaveBeenCalled();
});

test("returns ok with node problems counted", async () => {
  designSnapshotLayout.mockResolvedValue({
    nodes: [
      { id: "a", name: "A", type: "frame", problems: ["overflow", "clipped"] },
      { id: "b", name: "B", type: "text", problems: [] },
    ],
  });
  const result = await readLayoutDiagnostics(true, "ws", "root");
  expect(result.status).toBe("ok");
  expect(result.problemCount).toBe(2);
  expect(result.nodes.map((node) => node.id)).toEqual(["a", "b"]);
  expect(result.error).toBeUndefined();
});

test.each([
  new Error(
    "Error invoking remote method 'roder:design-snapshot-layout': Error: Method not found: design/snapshot_layout",
  ),
  new Error("JSON-RPC error -32601: unknown"),
  { code: -32601, message: "nope" },
  new Error("design/snapshot_layout is not supported by this server"),
])("classifies method-not-found as unsupported: %#", async (failure) => {
  designSnapshotLayout.mockRejectedValue(failure);
  const result = await readLayoutDiagnostics(true, "ws", "root");
  expect(result.status).toBe("unsupported");
  expect(result.error).toBeUndefined();
});

test.each([
  "No active design document for this workspace",
  "workspace not found",
  "canvas is not open",
  "Request timed out",
])("surfaces runtime failure as error with the real message: %s", async (message) => {
  designSnapshotLayout.mockRejectedValue(new Error(message));
  const result = await readLayoutDiagnostics(true, "ws", "root");
  expect(result.status).toBe("error");
  expect(result.error).toContain(message);
  expect(result.nodes).toEqual([]);
  expect(result.problemCount).toBe(0);
});

test("non-Error rejections still produce a readable error", async () => {
  designSnapshotLayout.mockRejectedValue("boom");
  const result = await readLayoutDiagnostics(true, "ws", "root");
  expect(result.status).toBe("error");
  expect(result.error).toBe("boom");
});

test("isMethodNotFoundError ignores unrelated messages", () => {
  expect(isMethodNotFoundError(new Error("No active document"))).toBe(false);
  expect(isMethodNotFoundError(undefined)).toBe(false);
  expect(isMethodNotFoundError({ code: -32000, message: "x" })).toBe(false);
});

test("DesignDiagnosticsPanel renders real error and Retry button on runtime error without blaming app-server", () => {
  const html = renderToStaticMarkup(
    createElement(DesignDiagnosticsPanel, {
      diagnostics: {
        status: "error",
        error: "No active design document for workspace",
        nodes: [],
        problemCount: 0,
      },
      selectedId: null,
      onSelectNode: () => {},
      onRefresh: () => Promise.resolve(),
    }),
  );
  expect(html).toContain("No active design document for workspace");
  expect(html).toContain("Retry");
  expect(html).not.toContain("bundled app-server");
  expect(html).not.toContain("design/snapshot_layout");
});

test("DesignDiagnosticsPanel renders app-server notice only when status is unsupported", () => {
  const html = renderToStaticMarkup(
    createElement(DesignDiagnosticsPanel, {
      diagnostics: { status: "unsupported", nodes: [], problemCount: 0 },
      selectedId: null,
      onSelectNode: () => {},
      onRefresh: () => Promise.resolve(),
    }),
  );
  expect(html).toContain("design/snapshot_layout");
  expect(html).not.toContain("Retry");
});

test("DesignDiagnosticsPanel renders checked summary and problem list when status is ok", () => {
  const html = renderToStaticMarkup(
    createElement(DesignDiagnosticsPanel, {
      diagnostics: {
        status: "ok",
        nodes: [{ id: "n1", name: "Hero", type: "frame", problems: ["Clipped child"] }],
        problemCount: 1,
      },
      selectedId: null,
      onSelectNode: () => {},
      onRefresh: () => Promise.resolve(),
    }),
  );
  expect(html).toContain("Review");
  expect(html).toContain("Hero");
  expect(html).toContain("Clipped child");
  expect(html).toContain("Refresh");
});
