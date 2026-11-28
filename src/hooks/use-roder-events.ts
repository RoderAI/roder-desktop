import { useEffect, useState } from "react";
import { roderAgentsIpc } from "@/lib/roder-agents-ipc";
import { roderIpc } from "@/lib/roder-ipc";
import type { RoderWorkerEvent } from "@/lib/roder-board";
import type { RoderEvent } from "@/types/roder-agents";

/** The worker events among a Roder's events, in the shape the Threads and Overview tabs take. */
export function roderWorkerEvents(events: RoderEvent[]): RoderWorkerEvent[] {
  return events.flatMap((event) =>
    event.threadId !== null && event.kind !== "userComment" && event.kind !== "answerHeld"
      ? [
          {
            id: event.id,
            threadId: event.threadId,
            kind: event.kind,
            summary: event.summary,
            at: event.at,
            acknowledged: event.acknowledged,
          },
        ]
      : [],
  );
}

/** A Roder's worker events (slice 7 supervision), reloaded whenever the Roder changes. */
export function useRoderWorkerEvents(roderId: string): RoderWorkerEvent[] {
  const [events, setEvents] = useState<RoderWorkerEvent[]>([]);
  useEffect(() => {
    let mounted = true;
    const load = () =>
      void roderAgentsIpc
        .events(roderId)
        .then((result) => {
          if (mounted) setEvents(roderWorkerEvents(result.events));
        })
        .catch(() => {});
    load();
    const unsubscribe = roderIpc.onNotification((notification) => {
      if (notification.method === "desktop/roders/changed") load();
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [roderId]);
  return events;
}
