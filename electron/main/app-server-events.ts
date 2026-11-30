export type AppServerEvent = {
  id: number;
  at: string;
  kind: "request" | "response" | "error" | "notification" | "status" | "stderr";
  method?: string;
  payload: unknown;
};

export type AppServerEventLog = {
  getEvents: () => AppServerEvent[];
  record: (kind: AppServerEvent["kind"], method: string | undefined, payload: unknown) => void;
  setStreamEnabled: (sender: Electron.WebContents, enabled: boolean) => void;
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

export function createAppServerEventLog(
  sendToRenderer: (channel: string, payload: unknown) => void,
): AppServerEventLog {
  const events: AppServerEvent[] = [];
  const streamCleanups = new Map<number, () => void>();

  function setStreamEnabled(sender: Electron.WebContents, enabled: boolean): void {
    const senderId = sender.id;
    if (!enabled) {
      const cleanup = streamCleanups.get(senderId);
      streamCleanups.delete(senderId);
      cleanup?.();
      return;
    }
    if (sender.isDestroyed() || streamCleanups.has(senderId)) {
      return;
    }
    const onGone = () => {
      setStreamEnabled(sender, false);
    };
    const onNavigate = (_event: Electron.Event, _url: string, isInPlace: boolean, isMainFrame: boolean) => {
      if (!isInPlace && isMainFrame) {
        setStreamEnabled(sender, false);
      }
    };
    sender.once("destroyed", onGone);
    sender.once("render-process-gone", onGone);
    sender.on("did-start-navigation", onNavigate);
    streamCleanups.set(senderId, () => {
      if (!sender.isDestroyed()) {
        sender.removeListener("destroyed", onGone);
        sender.removeListener("render-process-gone", onGone);
        sender.removeListener("did-start-navigation", onNavigate);
      }
    });
  }

  function record(kind: AppServerEvent["kind"], method: string | undefined, payload: unknown): void {
    const event: AppServerEvent = {
      id: events.length > 0 ? events[events.length - 1].id + 1 : 1,
      at: new Date().toISOString(),
      kind,
      method,
      payload,
    };
    events.push(event);
    if (events.length > 500) {
      events.splice(0, events.length - 500);
    }
    if (streamCleanups.size > 0) {
      sendToRenderer("appserver:event", event);
    }
  }

  return {
    getEvents: () => events,
    record,
    setStreamEnabled,
  };
}
