// A minimal Chrome DevTools Protocol client for driving the desktop renderer in
// scripts/e2e-roders.mjs. It uses Node's built-in WebSocket and fetch, so it adds
// no dependency.

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls `probe` until it returns something truthy, or throws after `timeoutMs`. */
export async function waitFor(label, probe, { timeoutMs = 30_000, intervalMs = 500 } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  for (;;) {
    try {
      const value = await probe();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() > deadline) {
      const detail = lastError ? ` (last error: ${lastError.message ?? lastError})` : "";
      throw new Error(`Timed out after ${Math.round(timeoutMs / 1000)}s waiting for ${label}${detail}`);
    }
    await sleep(intervalMs);
  }
}

/** The page targets a running app exposes on its remote debugging port. */
export async function listPageTargets(port) {
  const response = await fetch(`http://127.0.0.1:${port}/json/list`);
  const targets = await response.json();
  return targets.filter((target) => target.type === "page");
}

export class CdpSession {
  #socket;
  #nextId = 1;
  #pending = new Map();

  static async connect(webSocketDebuggerUrl) {
    const session = new CdpSession();
    await new Promise((resolve, reject) => {
      const socket = new WebSocket(webSocketDebuggerUrl);
      session.#socket = socket;
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("Could not connect to the app's debugging port")), {
        once: true,
      });
      socket.addEventListener("message", (event) => session.#onMessage(String(event.data)));
      socket.addEventListener("close", () => {
        for (const { reject: fail } of session.#pending.values()) fail(new Error("The app closed the connection"));
        session.#pending.clear();
      });
    });
    return session;
  }

  #onMessage(data) {
    const message = JSON.parse(data);
    if (message.id === undefined) return;
    const pending = this.#pending.get(message.id);
    if (!pending) return;
    this.#pending.delete(message.id);
    if (message.error) pending.reject(new Error(`${pending.method}: ${message.error.message}`));
    else pending.resolve(message.result);
  }

  send(method, params = {}) {
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject, method });
      this.#socket.send(JSON.stringify({ id, method, params }));
    });
  }

  /**
   * Runs `fn(...args)` in the page and returns its JSON value. `fn` is sent as source text, so it
   * can use only its arguments and page globals. Promises are awaited.
   */
  async evaluate(fn, ...args) {
    const expression = `(${fn.toString()})(...${JSON.stringify(args)})`;
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (result.exceptionDetails) {
      const detail = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text;
      throw new Error(`In the page: ${detail}`);
    }
    return result.result.value;
  }

  async pressKey(key, { code = key, keyCode, modifiers = 0, text } = {}) {
    const base = { key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, modifiers };
    await this.send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...base, text });
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
  }

  async insertText(text) {
    await this.send("Input.insertText", { text });
  }

  /**
   * PNG bytes of the given CSS-pixel rectangle of the page. A window that macOS considers hidden
   * paints no frames and the capture never answers, so a slow capture brings the window forward
   * and tries once more.
   */
  async screenshot(clip, { timeoutMs = 10_000 } = {}) {
    const capture = () =>
      this.send("Page.captureScreenshot", {
        format: "png",
        clip: clip ? { ...clip, scale: 1 } : undefined,
        captureBeyondViewport: false,
      });
    const timedOut = Symbol("timed out");
    const expire = (ms) => sleep(ms).then(() => timedOut);
    let result = await Promise.race([capture(), expire(timeoutMs)]);
    if (result === timedOut) {
      await this.send("Page.bringToFront");
      result = await Promise.race([capture(), expire(timeoutMs * 3)]);
    }
    if (result === timedOut) throw new Error("The app did not paint a frame for the screenshot");
    return Buffer.from(result.data, "base64");
  }

  close() {
    this.#socket?.close();
  }
}
