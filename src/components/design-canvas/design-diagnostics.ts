import { roderIpc } from "@/lib/roder-ipc";
import type { DesignLayoutDiagnostics } from "./design-canvas-types";

const METHOD_NOT_FOUND_CODE = -32601;

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string") {
    return error;
  }
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return "Unknown error";
}

/**
 * True when a JSON-RPC failure means the server does not implement the method
 * (as opposed to the method running and failing, e.g. no active document).
 */
export function isMethodNotFoundError(error: unknown): boolean {
  if (error && typeof error === "object" && "code" in error && error.code === METHOD_NOT_FOUND_CODE) {
    return true;
  }
  if (error === null || error === undefined) {
    return false;
  }
  const message = errorMessage(error).toLowerCase();
  return (
    message.includes(String(METHOD_NOT_FOUND_CODE)) ||
    message.includes("method not found") ||
    message.includes("not supported")
  );
}

export async function readLayoutDiagnostics(
  canInspectLayout: boolean,
  workspaceId: string,
  rootId: string,
): Promise<DesignLayoutDiagnostics> {
  if (!canInspectLayout) {
    return { status: "unsupported", nodes: [], problemCount: 0 };
  }
  try {
    const layout = await roderIpc.designSnapshotLayout(workspaceId, rootId);
    const rawNodes = Array.isArray(layout?.nodes) ? layout.nodes : [];
    const nodes = rawNodes.map((node) => ({
      id: node.id,
      name: node.name,
      type: node.type,
      problems: Array.isArray(node.problems) ? node.problems : [],
    }));
    return {
      status: "ok",
      nodes,
      problemCount: nodes.reduce((count, node) => count + node.problems.length, 0),
    };
  } catch (error) {
    if (isMethodNotFoundError(error)) {
      return { status: "unsupported", nodes: [], problemCount: 0 };
    }
    return { status: "error", error: errorMessage(error), nodes: [], problemCount: 0 };
  }
}
