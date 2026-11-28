// A Roder's events, modelled on the reference coordinator design's `zapper_events`
// (crates/engine/src/zappers.rs `record_event`, `events`, `acknowledge`;
// zappers/supervision.rs `event_id`, `bounded_report`).
//
// An event's id is a hash of what produced it (the Roder, the thread, the
// kind and the turn or request), so a notification that repeats, or a turn
// seen again after a restart, finds its event already recorded. Events are
// kept per Roder at `<directory>/<roderId>.json` and survive restarts with
// their `reported`, `notified` and `acknowledged` flags, so nothing is
// delivered or appended twice and nothing is lost while a Roder is paused.
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { roderEventKinds, type RoderEvent } from "../../src/types/roder-agents";

/** The most of a worker's final message an event keeps (as in the reference design's `bounded_report`). */
export const RODER_REPORT_MAX_CHARS = 16_384;
/** Events kept per Roder; the oldest acknowledged ones go first. */
export const RODER_EVENT_LIMIT = 1000;

/** A stable id for the parts that produced an event. */
export function roderEventId(parts: string[]): string {
  return createHash("sha256").update(parts.join("\0")).digest("hex").slice(0, 32);
}

/** `text` cut to `RODER_REPORT_MAX_CHARS` characters, with "…" when something was cut. */
export function boundedReport(text: string): string {
  const chars = Array.from(text);
  return chars.length <= RODER_REPORT_MAX_CHARS ? text : `${chars.slice(0, RODER_REPORT_MAX_CHARS).join("")}…`;
}

/**
 * The status a report states: its last `Status: done` or `Status: blocked`
 * (also `Status: needs…`), wherever it sits. The Claude Code provider stores
 * a whole turn as one message, so the status often follows the worker's
 * narration with no line break ("…I'll create the file.Status: done").
 * Markdown emphasis around it is allowed. Reports without one carry none.
 */
export function reportStatus(summary: string): "done" | "blocked" | null {
  let status: "done" | "blocked" | null = null;
  for (const match of summary.matchAll(/status:[\s*_]*(done|blocked|needs)/gi))
    status = match[1].toLowerCase() === "done" ? "done" : "blocked";
  return status;
}

type Ledger = { version: 1; events: RoderEvent[] };

function valid(event: RoderEvent): boolean {
  return (
    !!event &&
    typeof event.id === "string" &&
    !!event.id &&
    (event.threadId === null || typeof event.threadId === "string") &&
    roderEventKinds.includes(event.kind) &&
    typeof event.summary === "string" &&
    (event.issueId === null || typeof event.issueId === "string") &&
    Number.isFinite(event.at) &&
    typeof event.acknowledged === "boolean" &&
    typeof event.notified === "boolean" &&
    typeof event.reported === "boolean"
  );
}

export type RoderEventStore = ReturnType<typeof createRoderEventStore>;

/** One event ledger per Roder. Callers run in the Roder service's queue. */
export function createRoderEventStore(directory: string) {
  const cache = new Map<string, Ledger>();
  const path = (roderId: string) => {
    if (!/^[a-f0-9-]{36}$/.test(roderId)) throw new Error("Invalid Roder id");
    return join(directory, `${roderId}.json`);
  };
  async function load(roderId: string): Promise<Ledger> {
    const cached = cache.get(roderId);
    if (cached) return cached;
    let ledger: Ledger;
    try {
      ledger = JSON.parse(await readFile(path(roderId), "utf8")) as Ledger;
      if (ledger?.version !== 1 || !Array.isArray(ledger.events) || !ledger.events.every(valid))
        throw new Error("Invalid Roder events; refusing to overwrite them");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      ledger = { version: 1, events: [] };
    }
    cache.set(roderId, ledger);
    return ledger;
  }
  async function save(roderId: string, ledger: Ledger) {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFile(`${path(roderId)}.tmp`, JSON.stringify(ledger, null, 2), { mode: 0o600 });
    await rename(`${path(roderId)}.tmp`, path(roderId));
  }
  /** Drop the oldest acknowledged events, then the oldest of any, down to the limit. */
  function trim(ledger: Ledger) {
    while (ledger.events.length > RODER_EVENT_LIMIT) {
      const at = ledger.events.findIndex((event) => event.acknowledged);
      ledger.events.splice(at === -1 ? 0 : at, 1);
    }
  }
  async function update(roderId: string, ids: Iterable<string>, change: (event: RoderEvent) => boolean) {
    const ledger = await load(roderId);
    const wanted = new Set(ids);
    let changed = 0;
    for (const event of ledger.events) if (wanted.has(event.id) && change(event)) changed++;
    if (changed) await save(roderId, ledger);
    return changed;
  }

  return {
    /** Every event, oldest first. */
    async list(roderId: string): Promise<RoderEvent[]> {
      return structuredClone((await load(roderId)).events);
    },
    async has(roderId: string, id: string): Promise<boolean> {
      return (await load(roderId)).events.some((event) => event.id === id);
    },
    /** Record an event unless one with its id exists. Returns whether it was new. */
    async record(roderId: string, event: RoderEvent): Promise<boolean> {
      const ledger = await load(roderId);
      if (ledger.events.some((entry) => entry.id === event.id)) return false;
      ledger.events.push(structuredClone(event));
      trim(ledger);
      await save(roderId, ledger);
      return true;
    },
    /** Mark events handled. Returns how many changed. */
    acknowledge(roderId: string, ids: Iterable<string>) {
      return update(roderId, ids, (event) => !event.acknowledged && (event.acknowledged = true));
    },
    /** Mark events as delivered in an Activity update, or (`false`) as still to deliver. */
    notified(roderId: string, ids: Iterable<string>, value = true) {
      return update(roderId, ids, (event) => event.notified !== value && ((event.notified = value), true));
    },
    reported(roderId: string, ids: Iterable<string>) {
      return update(roderId, ids, (event) => !event.reported && (event.reported = true));
    },
  };
}
