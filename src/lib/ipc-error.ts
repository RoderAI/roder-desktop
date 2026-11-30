const DEFAULT_ERROR_MESSAGE = "An unexpected error occurred.";

const ELECTRON_IPC_PREFIX = /^Error invoking remote method ['"][^'"]+['"]:\s*/iu;
const JS_ERROR_PREFIX =
  /^(?:Uncaught\s+)?(?:Error|TypeError|RangeError|SyntaxError|ReferenceError|URIError|EvalError|AggregateError):\s*/u;
const JSON_RPC_PREFIX = /^(?:JSON-?RPC|RPC)\s+error(?:\s*\(?-?\d+\)?)?:\s*/iu;
const JSON_RPC_CODE_PREFIX = /^\[?-32\d{3}\]?:\s*/u;

/**
 * Strips Electron IPC invocation prefixes (`Error invoking remote method '...': Error:`)
 * and verbose JSON-RPC wrappers into clean user-facing error text.
 */
export function formatIpcError(error: unknown): string {
  const raw = extractRawErrorMessage(error);
  if (!raw) {
    return DEFAULT_ERROR_MESSAGE;
  }

  let current = raw.trim();
  for (let pass = 0; pass < 6; pass += 1) {
    const next = peelErrorWrapper(current);
    if (next === current) {
      break;
    }
    current = next;
  }

  const normalized = current.replace(/\s*\n\s*/gu, " ").trim();
  return normalized || DEFAULT_ERROR_MESSAGE;
}

function extractRawErrorMessage(error: unknown): string {
  if (typeof error === "string") {
    return error;
  }
  if (error instanceof Error) {
    return error.message;
  }
  if (error !== null && typeof error === "object") {
    const record = error as Record<string, unknown>;
    if (record.error !== null && typeof record.error === "object") {
      const nested = (record.error as Record<string, unknown>).message;
      if (typeof nested === "string") {
        return nested;
      }
    }
    if (typeof record.message === "string") {
      return record.message;
    }
    try {
      const serialized = JSON.stringify(error);
      return serialized === "{}" ? "" : serialized;
    } catch {
      return "";
    }
  }
  if (error === null || error === undefined) {
    return "";
  }
  return String(error);
}

function peelErrorWrapper(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    return "";
  }

  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    const unwrapped = unwrapJsonRpcObject(trimmed);
    if (unwrapped !== null) {
      return unwrapped.trim();
    }
  }

  const withoutElectron = trimmed.replace(ELECTRON_IPC_PREFIX, "");
  if (withoutElectron !== trimmed) {
    return withoutElectron.trim();
  }

  const withoutJsError = trimmed.replace(JS_ERROR_PREFIX, "");
  if (withoutJsError !== trimmed) {
    return withoutJsError.trim();
  }

  const withoutJsonRpc = trimmed.replace(JSON_RPC_PREFIX, "");
  if (withoutJsonRpc !== trimmed) {
    return withoutJsonRpc.trim();
  }

  const withoutCode = trimmed.replace(JSON_RPC_CODE_PREFIX, "");
  if (withoutCode !== trimmed) {
    return withoutCode.trim();
  }

  return trimmed;
}

function unwrapJsonRpcObject(jsonText: string): string | null {
  try {
    const parsed: unknown = JSON.parse(jsonText);
    if (parsed === null || typeof parsed !== "object") {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    if (record.error !== null && typeof record.error === "object") {
      const nested = (record.error as Record<string, unknown>).message;
      if (typeof nested === "string" && nested.trim()) {
        return nested;
      }
    }
    if (typeof record.message === "string" && record.message.trim()) {
      return record.message;
    }
    return null;
  } catch {
    return null;
  }
}
