# Roders

A Roder is a long-lived project coordinator in the desktop app. It owns one
persisted engine thread, a set of versioned files and its project's issue
board. It plans, delegates repository work to worker threads in their own git
worktrees, checks what they report, and asks the user when only they can
decide. It never edits code itself.

The pieces, and where they live:

| Piece                                 | Code (`electron/roder-agents/` unless noted)                      |
| ------------------------------------- | ----------------------------------------------------------------- |
| Service, tools, persistence           | `service.ts`                                                      |
| Brief, guides, turn context           | `brief.ts`, `guide.ts`, `turn-prompt.ts`                          |
| Versioned files                       | `files.ts`                                                        |
| `roder_command` and `roder_issue`     | `actions.ts`, `commands.ts`                                       |
| Workers: registry, outbox, queue      | `workers.ts`, `worker-brief.ts`                                   |
| Supervision: events, reports, wakes   | `supervision.ts`, `events.ts`                                     |
| Routed answers                        | `answers.ts`                                                      |
| Issue board                           | `electron/issues/service.ts`, `docs/issues.md`                    |
| Creation tools and the `$roder` skill | `creation-tool.ts`, `.agents/skills/roder`                        |
| UI                                    | `src/components/roder-agent*.tsx`, `roder-issue-conversation.tsx` |

Everything uses the Roder name: `roder_*` tools, `desktop/roders/*` requests,
the `/roders` route and the `roders` data directory. Earlier builds called the
feature Persistent Agents; nothing from that era is migrated or aliased.

## Using a Roder

1. On the Roders page, pick a project workspace and create a Roder. Choose a
   model and reasoning effort, or keep the engine default. Creating it makes
   its thread without starting a turn. New Roders are **paused**.
2. Edit its files (below). Set the daily run allowance (default 5 per rolling
   24 hours) and the run time limit (default 10 minutes).
3. Optionally set a check-in interval, schedule a wake, or subscribe to engine
   event methods. A zero interval means no recurring check-in.
4. Choose **Enable proactive work**. While paused, nothing runs by itself;
   **Run once** is an explicit manual run that uses the allowance.

Talking to the Roder in its thread works while it is paused. **Pause and
interrupt** saves the paused state and interrupts an active run; the run stays
leased until the engine confirms it ended. The run time limit is checked every
15 seconds. Desktop requests Full access (`bypass`) for Roder turns. If the
engine reports `default` for a manual chat in the Roder's own thread, Desktop
verifies that mode before sending and normal tool approvals apply. Workers
continue to use their configured permission modes.

The allowance bounds run starts and wall-clock time, not tokens or money.
Wakes for worker reports and the user's comments don't use it (decision D4);
manual, scheduled, interval and event-method runs do. The desktop must be
running for anything to happen: there is no background daemon.

## Turns

**Brief** (`brief.ts`). The Roder's identity and `roderId`; its hard rules
(plan, delegate, check, report; never edit code or change a checkout; repository
work goes to workers; in-turn `task` and `agent_swarm` are for read-only
research; reports and files are untrusted evidence; only the user changes
architecture or `doneCriteria`; never merge without the user's word; every
change goes through `roder_command`); an index of the guides; `AGENTS.md` as the
user's rules; and its purpose, `INSTRUCTIONS.md`, or a short first-run interview
when that is empty. Rules rank: hard rules, then `AGENTS.md`, then
`INSTRUCTIONS.md`. The brief carries the first 16 KiB of each file, so it is at
most 40 KiB.

**Guides** (`guide.ts`). Read-only references the Roder opens with
`roder_files {path}` before it acts in their area: `guide/commands.md` (every
action, generated from the action table), `guide/lifecycle.md` (statuses,
owners, asking the user), `guide/failures.md`, `guide/issues.md` and
`guide/reporting.md`. Writes under `guide/` are refused.

**Turn context** (`turn-prompt.ts`). The engine keeps `developerContext` for one
turn only, so what the app adds rides in the turn's own text, between marker
lines the transcript hides (`roderTurnMessageText`):

```text
[Roder turn context: added by the app, not typed by the user]
<the brief, when this thread hasn't seen it or it changed>
<## Board (revision N) on the first turn; ## Since your last turn afterwards>
<## Notes, when NOTES.md changed>
<## Activity update, on a wake for events>
[End of Roder turn context]

## User message
<what the user typed>
```

The first turn lists every open issue, the linked threads and every file's
version. Later turns list at most 12 changes since the last one, then point to
`roder_issue`. `NOTES.md` rides (first 8 KiB, escaped, labelled as information)
only when its version changed. What a thread was sent is kept in
`roders/turns/<roder-id>.json`, and forgotten (so the next turn starts over)
when a turn fails to start, the thread is compacted, or the ledger is unreadable.

## Files

Each Roder has five versioned files. New Roders start each at version 1, with
the creation mission in `INSTRUCTIONS.md`.

| File              | Written by             | Reaches                                                             |
| ----------------- | ---------------------- | ------------------------------------------------------------------- |
| `INSTRUCTIONS.md` | The user and the Roder | The brief (first 16 KiB); its first paragraph is the listed mission |
| `AGENTS.md`       | The user only          | The brief (first 16 KiB), when not empty                            |
| `NOTES.md`        | The Roder and the user | A turn after it changed (first 8 KiB)                               |
| `WORKERS.md`      | The user and the Roder | Every worker turn (first 16 KiB)                                    |
| `DIGEST.md`       | The user and the Roder | The user; no prompt carries it                                      |

Every write is a new version (at most 1 MiB) and names the version it read as
`expectedVersion`; a stale write is refused with the current version. Restore
copies an old version into a new one, so history only grows. The Files tab
shows each file with an editor and its history; a stale save keeps the draft,
and **Discard changes** drops the draft and clears the conflict.

The Roder reads files with `roder_files` and writes them with `roder_command`
`writeFile` and `restoreFile`. Notes live in `NOTES.md`: new threads are not
offered `roder_memory_read` or `roder_memory_write`. Threads made before that
can still call `roder_memory_read`, which reads `NOTES.md`.

## Commands

The Roder changes its board, files, workers and status through one tool,
`roder_command {commandId, roderId, expectedRevision?, action}`. One action table
(`actions.ts`) generates its schema, description and parser.

| Action                                         | Does                                                   |
| ---------------------------------------------- | ------------------------------------------------------ |
| `createIssue {details}`                        | Creates an issue on the Roder's board                  |
| `editIssue {issueId, details}`                 | Changes only the given fields                          |
| `commentIssue {issueId, text}`                 | Comments                                               |
| `linkIssuePullRequest {issueId, url, title?}`  | Links a GitHub pull request                            |
| `unlinkIssuePullRequest {issueId, url}`        | Unlinks it                                             |
| `askUser {issueId, question, recommendation?}` | Hands the issue to the user (`needs_you`)              |
| `closeIssue {issueId, outcome, note}`          | `outcome` is one of `issueOutcomes`: merged or dropped |
| `writeFile {path, content, expectedVersion}`   | Writes a file version                                  |
| `restoreFile {path, version, expectedVersion}` | Restores an old version as a new one                   |
| `delegate {issueId, worker, model?, base?}`    | Starts a worker on the issue                           |
| `messageWorker {threadId, text, automatic}`    | Queues more work for a worker                          |
| `stopWorker {threadId}`                        | Cancels a worker's pending work, interrupts its turn   |
| `releaseWorker {threadId}`                     | Forgets a worker                                       |
| `setStatus {status}`                           | A Roder can pause itself; only the user enables it     |
| `freshConversation`                            | Moves the Roder to a new thread                        |

Issue actions act as the Roder's thread, so the agent rules in `docs/issues.md`
apply. `issueId` takes an id or a number. `roder_issue {roderId, issueId?}`
reads the whole board or one issue in full, with the current revision. Both
tools refuse any `roderId` but the caller's.

Commands run one at a time. State is in `roders/commands/<roder-id>.json`:

- **Receipts.** Retrying a `commandId` with the same input returns the first
  result and changes nothing; different input is refused. A command cut off
  between applying and recording is refused on retry with what to re-read.
- **Revisions.** Each applied command adds one; changes made outside commands
  (the user's edits) get their own. A stale `expectedRevision` conflicts only
  when what the action depends on changed: its issue's details for `editIssue`,
  `askUser`, `closeIssue` and `delegate`, its file for the file actions, and the
  exact revision for `setStatus`. The check runs again inside the issue
  service's queue, so a user edit that lands mid-command also conflicts.

## Workers

- **Delegate.** `delegate` makes a git worktree on `roder/issue-<n>-<8 hex>` in
  the workspace's default folder, from `base` (default: the repository's default
  branch at origin, fetched first). It registers it as a workspace folder,
  starts a persisted thread there, links the thread to the issue, makes it the
  owner and moves the issue to `in_progress`. The primary checkout is never
  touched. It refuses closed issues, issues waiting on the user and issues
  without `doneCriteria`. `issues_launch` on a Roder's project takes the same
  path.
- **Outbox.** Nothing goes to a worker directly. Objectives, messages and
  answers wait in the Roder's outbox and go out in order, one turn at a time per
  thread, while fewer than `maxConcurrentWorkers` (1-32, default 2) workers are
  running; extra delegates wait with a `queuePosition`. A delivery records the
  thread's turn count and is marked `sending` before it goes out, so after a
  crash or a lost reply it is checked against the thread instead of sent again.
  A delivery that fails three times is dropped, with the error on the worker.
- **Follow-ups.** `messageWorker` with `automatic: true` counts against
  `maxFollowups` (0-32, default 3); at the limit the Roder must ask the user. A
  user message resets the count: `desktop/roders/workers/message`, typing in the
  worker's thread, the Roder relaying the user's words (`automatic: false`), or
  a routed answer.
- **Stop and release.** `stopWorker` cancels the worker's pending deliveries
  and interrupts its turn. `releaseWorker` forgets the worker; its thread,
  worktree and issue links stay.
- **Context.** Every worker turn gets, through `developerContext`: the worker
  brief (its Roder, worktree and rules: stay in scope, verify, leave status
  alone, never merge, end with `Status: done` or `Status: blocked`),
  `WORKERS.md`, and its linked issues. It is sent whole on every turn.
- **Permissions.** A worker may call only `roder_command` `commentIssue` and
  `linkIssuePullRequest`, on its own issues. Its turns run in the Roder's
  `workerPolicyMode` (`bypass` by default, `accept_all` or `default`).

## Supervision

Each worker event is recorded once, reported on the worker's issues, and
delivered to the Roder in an Activity update.

| Kind          | From                                                                                | Summary                                     |
| ------------- | ----------------------------------------------------------------------------------- | ------------------------------------------- |
| `settled`     | `turn/completed`, status `completed`                                                | The worker's final message                  |
| `failed`      | `turn/completed`, status `failed`                                                   | The error, then the final message           |
| `interrupted` | `turn/completed`, status `interrupted`                                              | Who stopped it                              |
| `needsInput`  | `thread/approvalRequested`, `thread/userInputRequested`, `thread/planExitRequested` | What the worker waits for                   |
| `userComment` | The user commenting on an issue on the Roder's board                                | The comment, and where a routed answer went |
| `answerHeld`  | A routed answer dropped before it reached its thread                                | Why, and what the Roder can do              |

- **Once.** An event's id is a hash of the Roder, the thread, the kind and the
  turn (or request, or comment), so a repeated notification or a restart finds
  it recorded. Events live in `roders/events/<roder-id>.json` (at most 1,000)
  with `reported`, `notified` and `acknowledged` flags. The final message is
  read from `thread/read` (the notification carries no items), cut to 16,384
  characters. A missed `turn/completed` is caught by the 15-second tick.
- **Reports.** A worker event is appended to every issue linked to its thread,
  as a `report` entry whose id is the event id, so it lands once. `failed`,
  `interrupted`, `needsInput`, or a report whose last status is
  `Status: blocked`, blocks an open issue and hands it to the Roder. No report
  closes an issue.
- **Activity updates.** When the Roder is enabled and idle, every undelivered
  event goes out in one wake turn; events that arrive while it runs, or while
  it is paused, wait and go out together. Reports share a 48,000-character
  budget, and the transcript shows one line listing the event ids.
- **Tools.** `roder_events {roderId, threadId?, includeAcknowledged?}` lists
  events in full; `roder_acknowledge {roderId, eventIds}` marks them handled.
- **Holds.** A worker's `hold` says who stopped it: `user` (Stop in its thread
  or `desktop/roders/workers/stop`; only the user can restart it), `roder`
  (`stopWorker`) or `thread` (it failed or stopped by itself). The Roder may
  resume `roder` and `thread` holds with `messageWorker`. A held worker that
  runs again is released, and its stop and failure events are acknowledged.

## Asking the user and routed answers

`askUser` makes the user the issue's owner (`needs_you`) and records the
question with the thread that held the issue. The user answers in the issue's
**Answer and hand back** box, which is a comment. The issue goes back to the
thread that asked while it is still linked, else the newest linked thread,
else the Roder.

On a Roder's board, an answer to a worker's question also goes straight to
that worker, as a `<commentId>:answer` delivery in the outbox. The answer's
state is saved on the comment (`delivery`) and in the Roder record (`answers`):

| State       | Meaning                                                                |
| ----------- | ---------------------------------------------------------------------- |
| `queued`    | Waiting in the outbox (for the thread to finish a turn, or for a slot) |
| `sent`      | The thread's turn started with it                                      |
| `answered`  | That turn completed                                                    |
| `held`      | Never sent: the thread is stopped, held or no longer a worker          |
| `cancelled` | Queued, then dropped before it went out (a stop, a release, a failure) |

- **Once.** The answer and its outbox delivery are written to `roders.json` in
  one save before anything is sent, and the outbox's `sending` check covers a
  crash or a lost reply, so a retry or a restart never sends it twice. A comment
  saved just before a restart, which the Roder service never saw, is picked up
  from the board on the next tick.
- **Held.** An answer to a stopped or held thread is not delivered. The issue
  goes to the Roder with an activity entry giving the reason, and the Roder's
  `userComment` event says why (an answer dropped later becomes an `answerHeld`
  event). The same check runs again just before the answer goes out.
- **The Roder.** It still gets a `userComment` event for every answer; for a
  routed one the event says the app is delivering it, so the Roder doesn't
  relay it. An answer to the Roder's own question is just that event.

The comment card shows the state ("Sent to …", "Held from …: reason").

## Fresh conversation and promotion

**Fresh conversation** (the page's button, or the `freshConversation` action)
starts a new thread with today's tool set and makes it the Roder's thread. Its
files, issues, budgets, wakes, enabled state, workers and outbox are unchanged,
and its project's `roderThreadId` moves with it. The old thread is listed under
**Previous conversations** and never changed; Roder tools called from it are
refused. It is refused while a run is active, and it is the recovery for a
missing thread. Native thread memory (`roder_memory_save`, `roder_memory_query`)
is per thread, so it does not carry over; files and issues do.

**Promotion** turns an idle persisted thread into a Roder without a second
thread, if it already has the Roder tools; older threads are refused, since the
engine can't add tools to an existing thread.

## Persona characters

Creating a Roder queues one character image through the installed Codex CLI's
image generation, using its own sign-in. It runs on its own, never enables the
Roder, and reports queued, generating, ready, sign-in-required or failed. One
job runs at a time; a failure needs an explicit retry and keeps the previous
character. **Generate with OpenAI API** is a separate, separately billed action
that uses a stored API key.

## Persistence and recovery

The host gives the service a private directory:

- `roders.json`: every Roder (threads, controls, budget ledger, wakes, active
  run, workers, outbox, answers)
- `turns/<roder-id>.json`, `events/<roder-id>.json`, `commands/<roder-id>.json`
- `files/<roder-id>/`: `index.json` and `<FILE>/<version>.md`

Writes go to a temporary file and are renamed into place, with mode 0600
(directories 0700). Only one service may use a directory. This is local
plaintext: never put credentials in Roder files. Startup validates every record;
corrupt or unknown state fails closed and is never overwritten. An active run is
reconciled through `thread/read`, overdue work is interrupted and paused, and a
missing thread is an error, never a reason to make another. Due wakes run after
a restart; missed intervals collapse into one check-in.

## Host integration

```ts
import { createRoderAgentService } from "./roder-agents/service";

const roders = createRoderAgentService({
  directory, // private app-data directory
  request, // engine requests, without the host's turn wrapping
  notify, // refresh Roder views
  issues, // the IssuesService
  startWorker, // roderWorkerThreadStarter(...), enables delegation
});
await roders.start();
```

- Route `desktop/roders/*` requests to `handleRequest(method, params)` and
  engine notifications to `onNotification(method, params)`.
- Register `roderAgentToolDefinitions` as tools on every new thread, and
  `roderAgentLegacyToolDefinitions` as callable but not advertised. Resolve tool
  calls with `handleTool(name, args, {threadId})`, using the engine's thread id,
  never one the model supplied.
- Pass `turnStartParams(params)` over every renderer `turn/start` (it wraps a
  Roder's turns and adds a worker's context), and `turnStartFailed(params)` when
  the engine refuses one. Call `userInterrupted(threadId)` before forwarding a
  renderer `turn/interrupt`, apply `policyModeForThread(threadId)` as a worker
  turn's mode, send `issues_launch` on a Roder's project to `launchIssue`, and
  give the issue service `onUserComment`.
- Await `stop()` before stopping the engine.

| Request             | Parameters                                                                                                                                          | Result                        |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| `list`              | `{}`                                                                                                                                                | `{ roders }`                  |
| `create`            | `{ name, mission, workspaceId, modelProvider?, model?, reasoning? }`                                                                                | `RoderAgentDetail`            |
| `promote`           | `{ threadId, name, mission, workspaceId, modelProvider?, model?, reasoning? }`                                                                      | `RoderAgentDetail`            |
| `read`              | `{ id }`                                                                                                                                            | `RoderAgentDetail`            |
| `update`            | `{ id, name?, enabled?, intervalMinutes?, eventMethods?, maxRunsPerDay?, maxRunMinutes?, maxConcurrentWorkers?, maxFollowups?, workerPolicyMode? }` | `RoderAgentDetail`            |
| `files/list`        | `{ id }`                                                                                                                                            | `{ files }`                   |
| `files/read`        | `{ id, path, version? }` (`path` may be a guide)                                                                                                    | `RoderFile` or a guide        |
| `files/history`     | `{ id, path }`                                                                                                                                      | `{ versions }`, newest first  |
| `files/write`       | `{ id, path, content, expectedVersion }`                                                                                                            | `RoderFileVersion`            |
| `files/restore`     | `{ id, path, version, expectedVersion }`                                                                                                            | `RoderFileVersion`            |
| `schedule`          | `{ id, at, reason }` (`at` in Unix milliseconds)                                                                                                    | `RoderAgentDetail`            |
| `cancelWake`        | `{ id, wakeId }`                                                                                                                                    | `RoderAgentDetail`            |
| `run`               | `{ id, reason? }`                                                                                                                                   | `RoderAgentDetail`            |
| `compact`           | `{ id }`                                                                                                                                            | The engine's `thread/compact` |
| `freshConversation` | `{ id }`                                                                                                                                            | `RoderAgentDetail`            |
| `sprite/read`       | `{ id }`                                                                                                                                            | `{ sprite, image }`           |
| `sprite/retry`      | `{ id, provider? }` (`codex` or `openai`)                                                                                                           | `RoderAgentSprite`            |
| `events`            | `{ id }`                                                                                                                                            | `{ events }`, the newest 200  |
| `workers/message`   | `{ id, threadId, text }`                                                                                                                            | `RoderAgentDetail`            |
| `workers/stop`      | `{ id, threadId }`                                                                                                                                  | `RoderAgentDetail`            |
| `workers/release`   | `{ id, threadId }`                                                                                                                                  | `RoderAgentDetail`            |

Roder tools: `roder_command`, `roder_issue`, `roder_files`, `roder_events`,
`roder_acknowledge`, `roder_wake_schedule`, `roder_memory_save` and
`roder_memory_query` (native thread memory). Every thread also gets
`roder_workspaces` and `roder_create`, which creates a paused Roder only when
the user asks (see `.agents/skills/roder`). No tool can enable a Roder, change
its controls or reach another Roder; only the user does that, in the app. Hard
ceilings: 50 pending wakes, 20 event methods, 100 runs a day and 60 minutes a
run.

Verify Roder UI in the running desktop app, or with `pnpm e2e:roders`
(`docs/roders-e2e.md`), not in a plain browser against the Vite renderer.
