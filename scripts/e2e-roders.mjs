#!/usr/bin/env node
// End-to-end run of the Roders flow in the real desktop app, with the real engine and a real
// model, against a throwaway profile and a scratch git repository. See docs/roders-e2e.md.
//
//   node scripts/e2e-roders.mjs [--out <dir>] [--models <provider>:<model>[,<provider>:<model>...]]
//                               [--auth-dir <dir>] [--stop-after <step>] [--keep-open] [--keep-temp]
//
// It asserts on state (the issue store, the Roder registry, git), never on the model's wording.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CdpSession, listPageTargets, sleep, waitFor } from "./lib/cdp.mjs";
import {
  checkoutState,
  createSandbox,
  freePort,
  git,
  launchApp,
  openFilesUnder,
  processTree,
  processesMatching,
  realProfileDirs,
  snapshotDir,
} from "./lib/e2e-sandbox.mjs";
import { repoRoot } from "./lib/roder-distro.mjs";

const args = parseArgs(process.argv.slice(2));
const outDir = resolve(args.out ?? join(repoRoot, ".qa", "roders-e2e"));
// One GPT model through the engine's Codex sign-in and one Anthropic model through Claude Code.
const defaultModels = "codex:gpt-6.2-astra,claude-code:claude-sonnet-5-5";
const models = String(args.model ?? args.models ?? defaultModels)
  .split(",")
  .map((entry) => entry.trim())
  .filter(Boolean);
if (models.length > 1) process.exit(await runEachModel(models));
const [modelProvider, modelId] = models[0].split(":");
const authDir = resolve(args["auth-dir"] ?? process.env.RODER_E2E_AUTH_DIR ?? join(homedir(), ".roder", "auth"));
const stopAfter = args["stop-after"] ? Number(args["stop-after"]) : Infinity;

/** The Roders page has no landmark of its own, so it is tagged once it shows. */
const rodersPage = '[data-e2e="roders-page"]';
const tabPanel = `${rodersPage} [role="tabpanel"]`;

const minutes = (n) => n * 60_000;
const turnTimeout = minutes(Number(args["turn-minutes"] ?? 8));

const mission =
  "Keep the roders-e2e-scratch project tidy: turn each request into an issue and delegate it to a worker thread.";
const instructions = `${mission}

How to work in this project:

- For every request, create exactly one issue with roder_command createIssue, in status todo, with doneCriteria.
- Then hand it to a worker thread with roder_command delegate. Do not ask before delegating a small change.
- This is a scratch repository whose origin is a local bare repository. Workers commit on their own branch in their worktree. They never push and never open a pull request.
- When the user tells you to ask them something, use roder_command askUser on the issue.
`;
const request =
  "Add a CONTRIBUTING.md at the repository root containing exactly one line: Contributions are welcome. " +
  "Create one issue for this with doneCriteria, then delegate it to a worker thread right away. " +
  "Tell the worker to commit the file on its branch and not to push or open a pull request. Do not ask me anything first.";
const askRequest = (issueNumber) =>
  `Use roder_command askUser on issue #${issueNumber} now, with this question: ` +
  '"Should CONTRIBUTING.md also link to a code of conduct?" I will answer on the issue. Do nothing else this turn.';
const answer = "No. Keep CONTRIBUTING.md to the one line.";

/** The app's own text, which must never show as a thread title (roder-turn-message.ts, worker-brief.ts). */
const appText = /\[Roder turn context|\[End of Roder turn context|\[From the Roder "/;

/** @type {{ step: string; title: string; status: "pass" | "fail" | "pending" | "skipped"; detail: string }[]} */
const results = [];
const bugs = [];
const screenshots = [];
let failed = false;
let usedReasoning = "";

function record(step, title, status, detail) {
  results.push({ step, title, status, detail });
  const mark = { pass: "PASS", fail: "FAIL", pending: "PENDING", skipped: "SKIPPED" }[status];
  console.log(`[${mark}] ${step}. ${title}${detail ? `: ${detail}` : ""}`);
  if (status === "fail") failed = true;
}

function check(condition, message) {
  if (!condition) throw new Error(message);
}

mkdirSync(outDir, { recursive: true });
check(
  existsSync(join(repoRoot, "resources", "bin", "roder")),
  "resources/bin/roder is missing. Run pnpm bundle:roder first.",
);
check(
  existsSync(authDir),
  `No engine sign-in store at ${authDir}. Sign in with the desktop app or \`roder auth login <provider>\`, or pass --auth-dir.`,
);

// --- Evidence, before -------------------------------------------------------------------------

const profileDirs = realProfileDirs();
const profilesBefore = Object.fromEntries(profileDirs.map((dir) => [dir, snapshotDir(dir)]));
const authBefore = snapshotDir(authDir);
const startedAt = new Date().toISOString();

// Claude Code signs in through the login keychain (see docs/roders-e2e.md).
const keychainDir =
  modelProvider === "claude-code" && !args["no-keychain-link"] ? join(homedir(), "Library", "Keychains") : null;
const sandbox = createSandbox({ authDir, keychainDir });
let cdpPort = await freePort();
const primaryBefore = checkoutState(sandbox.scratch);
const originMain = git(sandbox.scratch, ["rev-parse", "origin/main"]);
console.log(`Sandbox: ${sandbox.root}`);
console.log(`Model: ${modelProvider}:${modelId}, sign-in store linked from ${authDir}`);

let app = launchApp({ sandbox, cdpPort, logPath: join(outDir, "app.log") });
let page;
let lsofHits = [];

const userDataFile = (...parts) => join(sandbox.userData, ...parts);
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const issueStore = () => readJson(userDataFile("issues", "issues.json"));
const roderStore = () => readJson(userDataFile("roders", "roders.json"));

try {
  await run();
} catch (error) {
  console.error(error);
  record("-", "Run aborted", "fail", String(error.message ?? error));
} finally {
  // What the app's processes hold open, while they are still alive.
  const pids = [...new Set([...processTree(app.child.pid), ...processesMatching(sandbox.root)])];
  lsofHits.push(...openFilesUnder(pids, profileDirs));
  if (args["keep-open"]) {
    writeFileSync(join(outDir, "session.json"), JSON.stringify({ sandbox, cdpPort }, null, 2));
    console.log(
      `App left running. CDP port ${cdpPort}; session in ${join(outDir, "session.json")}. Stop it with Ctrl-C.`,
    );
    await new Promise((done) => process.once("SIGINT", done).once("SIGTERM", done));
  }
  page?.close();
  await app.stop();
  await sleep(1500);
  writeReport(pids);
  if (!args["keep-temp"] && !args["keep-open"]) rmSync(sandbox.root, { recursive: true, force: true });
  else console.log(`Sandbox kept at ${sandbox.root}`);
}
process.exit(failed ? 1 : 0);

// --- The flow ---------------------------------------------------------------------------------

async function run() {
  await connect();

  let roder;
  let issue;
  let worker;
  const steps = [
    ["1", "Add the scratch project with the custom picker", async () => (await addProject(), "")],
    [
      "2",
      "Create a Roder and write INSTRUCTIONS.md",
      async () => {
        roder = await createRoder();
        return writeInstructions(roder);
      },
    ],
    ["3", "Send the Roder a small request", async () => sendToThread(roder.threadId, request)],
    [
      "4",
      "The Roder creates an issue with doneCriteria through roder_command",
      async () => (issue = await expectIssue(roder)).detail,
    ],
    [
      "5",
      "It delegates to a worker in a new worktree; the primary checkout is untouched",
      async () => (worker = await expectDelegation(roder, issue)).detail,
    ],
    [
      "6",
      "The worker makes the change in its worktree and reports Status: done",
      async () => expectWorkerDone(roder, worker),
    ],
    [
      "7",
      "The report lands on the issue and the Roder wakes with an Activity update",
      async () => expectSupervision(roder, issue, worker),
    ],
    [
      "8",
      "askUser, then Answer and hand back from the Roder page; the answer reaches the worker once",
      async () => askAndAnswer(roder, issue, worker),
    ],
    ["9", "Fresh conversation keeps files, issues and workers", async () => freshConversation(roder)],
    [
      "9b",
      "After a restart, thread titles are the app's and workers sit under the Roder's project",
      async () => restartAndCheckTitles(roder, issue, worker),
    ],
    ["10", "The Roder page tabs show the state", async () => showTabs(roder, issue, worker)],
  ];
  // "9b" runs between 9 and 10.
  const order = (step) => Number(step.replace(/b$/, ".5"));
  for (const [step, title, body] of steps) {
    if (order(step) > stopAfter) {
      record(step, title, "skipped", "--stop-after");
      continue;
    }
    try {
      const detail = await body();
      if (detail && typeof detail === "object" && detail.pending) record(step, title, "pending", detail.pending);
      else record(step, title, "pass", String(detail ?? ""));
    } catch (error) {
      await shot(`fail-step-${step}`).catch(() => {});
      record(step, title, "fail", String(error.message ?? error));
      // Later steps build on earlier state; 7 and 10 can still say something useful.
      if (["1", "2", "3", "4", "5"].includes(step))
        throw new Error(`Step ${step} failed; the rest of the flow depends on it`);
    }
  }
}

/** Attaches to the app window and waits for the engine and the sidebar. */
async function connect() {
  const target = await waitFor(
    "the app window",
    async () => (await listPageTargets(cdpPort)).find((entry) => !entry.url.startsWith("devtools://")),
    { timeoutMs: minutes(4), intervalMs: 1000 },
  );
  page = await CdpSession.connect(target.webSocketDebuggerUrl);
  await page.send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 2,
    mobile: false,
  });
  await waitFor("the engine", () => page.evaluate(async () => (await window.roderDesktop.status()).state === "ready"), {
    timeoutMs: minutes(3),
  });
  check(
    (await page.evaluate(() => window.roderDesktop.homeDir)) === sandbox.home,
    "The app is not running against the sandbox home",
  );
  await waitFor("the sidebar", () => clickButton({ label: "Add project", dryRun: true }));
}

// --- Step 1 -----------------------------------------------------------------------------------

async function addProject() {
  await clickButton({ label: "Add project" });
  await waitFor("the project picker", () =>
    page.evaluate(() => Boolean(document.querySelector('input[aria-label="Search folders"]'))),
  );
  // The picker opens in the sandbox home; search finds the scratch repository under it.
  await page.evaluate(() => document.querySelector('input[aria-label="Search folders"]').focus());
  await page.insertText("roders-e2e-scratch");
  await waitFor("the scratch folder in the picker", () =>
    pickerRows().then((rows) => rows.some((row) => row.path === sandbox.scratch)),
  );
  await waitFor(
    "the scratch folder to be selected",
    async () => {
      const rows = await pickerRows();
      if (rows.find((row) => row.selected)?.path === sandbox.scratch) return true;
      await page.pressKey("ArrowDown", { keyCode: 40 });
      return false;
    },
    { timeoutMs: 10_000, intervalMs: 200 },
  );
  const row = (await pickerRows()).find((entry) => entry.path === sandbox.scratch);
  check(row.isGitRepo, "The picker does not mark the scratch folder as a git repository");
  // The breadcrumb names this computer; keep the host name out of the picture.
  await page.evaluate(() => {
    const device = document.querySelector('[data-slot="project-picker-breadcrumb"] span');
    if (device) device.textContent = "This computer";
  });
  await shot("01-project-picker", '[role="dialog"]');
  await page.pressKey("Enter", { keyCode: 13, modifiers: 4 }); // ⌘Enter: Add project
  await waitFor("the project dialog", () =>
    page.evaluate(() => /Add project Roder/.test(document.querySelector('[role="dialog"]')?.innerText ?? "")),
  );
}

function pickerRows() {
  return page.evaluate(() =>
    [...document.querySelectorAll('[role="listbox"][aria-label="Folders"] [role="option"]')].map((row) => ({
      path: row.title,
      selected: row.getAttribute("aria-selected") === "true",
      isGitRepo: Boolean(row.querySelector('[data-slot="project-picker-git"]')),
    })),
  );
}

// --- Step 2 -----------------------------------------------------------------------------------

async function createRoder() {
  const folders = await page.evaluate(() => document.querySelector('[role="dialog"]').innerText);
  check(
    folders.includes("roders-e2e-") && !folders.includes(repoRoot),
    "The project dialog does not list the scratch folder",
  );
  await page.evaluate(() => document.querySelector('[role="dialog"] textarea').focus());
  await page.insertText(mission);
  await chooseModel();
  await shot("02-create-project-roder", '[role="dialog"]');
  await clickButton({ text: "Create project Roder", within: '[role="dialog"]' });
  const roder = await waitFor(
    "the Roder",
    async () => (await desktop("desktop/roders/list", {})).roders.find((entry) => entry.name === "roders-e2e-scratch"),
    { timeoutMs: 60_000 },
  );
  const workspaces = (await desktop("workspace/list", {})).workspaces;
  const workspace = workspaces.find((entry) => entry.id === roder.workspaceId);
  check(
    workspace?.roots.some((root) => root.path === sandbox.scratch),
    "The Roder's workspace is not the scratch project",
  );
  check(existsSync(userDataFile("roders", "roders.json")), "roders.json was not written to the sandbox profile");
  check(roder.enabled === false, "A new Roder must start paused");
  check(
    roder.modelProvider === modelProvider && roder.model === modelId,
    `The Roder runs ${roder.modelProvider}:${roder.model}, not ${modelProvider}:${modelId}`,
  );
  usedReasoning = roder.reasoning ?? "";
  return roder;
}

/** Picks the run's model in the dialog's model picker, unless it is already selected. */
async function chooseModel() {
  const catalog = (await desktop("model/list", {})).models;
  const model = catalog.find((entry) => entry.id === modelId && entry.modelProvider === modelProvider);
  check(model, `The engine has no model ${modelProvider}:${modelId}. Pass --models <provider>:<model>.`);
  await clickButton({ label: "Choose model", within: '[role="dialog"]' });
  const search = 'input[placeholder="Search models"]';
  await waitFor("the model picker", () =>
    page.evaluate((selector) => Boolean(document.querySelector(selector)), search),
  );
  await page.evaluate((selector) => document.querySelector(selector).focus(), search);
  await page.insertText(modelId);
  // The list groups models under a provider heading; take the match under this run's provider.
  const picked = await waitFor(
    `${modelProvider}:${modelId} in the model picker`,
    () =>
      page.evaluate((provider) => {
        const list = document.querySelector('[role="listbox"]');
        if (!list) return false;
        const slug = (text) => text.trim().toLowerCase().replaceAll(/\s+/g, "-");
        let heading = "";
        const walker = document.createTreeWalker(list, NodeFilter.SHOW_ELEMENT);
        const options = [];
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (node.getAttribute("role") === "option") options.push({ node, heading });
          else if (!node.children.length && !node.closest('[role="option"]') && node.textContent.trim())
            heading = slug(node.textContent);
        }
        const match = options.find((entry) => entry.heading === provider) ?? (options.length === 1 ? options[0] : null);
        if (!match) return false;
        match.node.click();
        return true;
      }, modelProvider),
    { timeoutMs: 10_000 },
  );
  check(picked, "The model picker did not offer the model");
  await waitFor("the model picker to close", () => page.evaluate(() => !document.querySelector('[role="listbox"]')));
}

async function writeInstructions(roder) {
  await openRoderPage(roder, "Files");
  await clickButton({ text: "INSTRUCTIONS.md", within: '[aria-label="Roder file list"]' });
  const editor = 'textarea[aria-label="INSTRUCTIONS.md content"]';
  await waitFor("the file editor", () =>
    page.evaluate((selector) => Boolean(document.querySelector(selector)), editor),
  );
  await page.evaluate((selector) => {
    const field = document.querySelector(selector);
    field.focus();
    field.select();
  }, editor);
  await page.insertText(instructions);
  await clickButton({ text: "Save INSTRUCTIONS.md", within: tabPanel });
  const filesDir = userDataFile("roders", "files", roder.id, "INSTRUCTIONS.md");
  await waitFor("INSTRUCTIONS.md version 2", () => existsSync(join(filesDir, "2.md")), { timeoutMs: 15_000 });
  check(
    readFileSync(join(filesDir, "2.md"), "utf8").trim() === instructions.trim(),
    "INSTRUCTIONS.md version 2 is not what was typed",
  );
  check(
    readFileSync(join(filesDir, "1.md"), "utf8").trim() === mission,
    "INSTRUCTIONS.md version 1 is not the mission",
  );
  return "INSTRUCTIONS.md v1 is the mission; v2 saved from the Files tab";
}

// --- Steps 3 to 6 -----------------------------------------------------------------------------

async function sendToThread(threadId, text) {
  await page.evaluate((id) => (location.hash = `#/threads/${id}`), threadId);
  const composer = '[contenteditable="true"][role="textbox"]';
  await waitFor("the composer", () =>
    page.evaluate(
      (selector, id) => location.hash.includes(id) && Boolean(document.querySelector(selector)),
      composer,
      threadId,
    ),
  );
  await sleep(800); // The thread view settles its focus after loading.
  await page.evaluate((selector) => document.querySelector(selector).focus(), composer);
  await page.insertText(text);
  await sleep(300);
  await clickButton({ label: "Send message" });
  await waitFor("the turn to start", async () => (await threadStatus(threadId)) === "running", {
    timeoutMs: 30_000,
    intervalMs: 300,
  }).catch(
    () => {}, // A very short turn can end between polls; the state checks that follow decide.
  );
  return "sent from the thread composer";
}

async function expectIssue(roder) {
  const issue = await waitFor(
    "an issue with doneCriteria on the Roder's board",
    () => {
      const store = issueStore();
      const project = store.projects.find((entry) => entry.roderThreadId === roder.threadId);
      return project && store.issues.find((entry) => entry.projectId === project.id && entry.doneCriteria?.trim());
    },
    { timeoutMs: turnTimeout, intervalMs: 2000 },
  );
  const created = issue.activity.find((entry) => entry.kind === "created");
  check(created?.actor.type === "roder", `The issue was created by ${created?.actor.type}, not by the Roder`);
  const ledger = readJson(userDataFile("roders", "commands", `${roder.id}.json`));
  check(
    ledger.receipts.some((receipt) => receipt.state === "applied"),
    "roder_command recorded no applied command",
  );
  const calls = await toolCalls(roder.threadId, "roder_command");
  check(
    calls.some((call) => actionOf(call)?.type === "createIssue"),
    "No roder_command createIssue call from the Roder's thread",
  );
  // The guides are how a Roder learns its commands. A model that fills optional arguments reads
  // them as {path, version: 1, history: false}; that must be answered, not refused.
  const guideReads = (await toolCalls(roder.threadId, "roder_files")).filter((call) =>
    String(call.arguments?.path ?? "").startsWith("guide/"),
  );
  const refused = guideReads.filter((call) => call.refused);
  check(!refused.length, `${refused.length} of ${guideReads.length} guide reads were refused`);
  const filled = guideReads.filter((call) => call.arguments.version !== undefined && call.arguments.version !== null);
  const refusedCommands = calls.filter((call) => call.refused).length;
  return {
    ...issue,
    detail:
      `#${issue.number} "${issue.title}" with doneCriteria (${issue.doneCriteria.length} chars); ` +
      `${guideReads.length} guide reads, none refused (${filled.length} sent a version); ` +
      `${calls.length} roder_command calls, ${refusedCommands} refused`,
  };
}

async function expectDelegation(roder, issue) {
  const worker = await waitFor(
    "a worker on the issue",
    () =>
      roderStore()
        .roders.find((entry) => entry.id === roder.id)
        ?.workers.find((entry) => entry.issueId === issue.id),
    { timeoutMs: turnTimeout, intervalMs: 2000 },
  );
  const thread = (await desktop("thread/read", { threadId: worker.threadId })).thread;
  const worktrees = git(sandbox.scratch, ["worktree", "list", "--porcelain"])
    .split("\n\n")
    .map((block) =>
      Object.fromEntries(block.split("\n").map((line) => [line.split(" ")[0], line.split(" ").slice(1).join(" ")])),
    );
  const worktree = worktrees.find((entry) => entry.worktree === thread.cwd);
  check(worktree, `The worker's cwd ${thread.cwd} is not a worktree of the scratch repository`);
  check(thread.cwd !== sandbox.scratch, "The worker runs in the primary checkout");
  check(
    /^refs\/heads\/roder\/issue-\d+-[0-9a-f]{8}$/.test(worktree.branch ?? ""),
    `Unexpected worker branch ${worktree.branch}`,
  );
  const forkPoint = git(thread.cwd, ["merge-base", "HEAD", "origin/main"]);
  check(forkPoint === originMain, "The worker's branch does not start from origin's default branch");
  const linked = issueStore().issues.find((entry) => entry.id === issue.id);
  check(linked.threadIds.includes(worker.threadId), "The issue is not linked to the worker thread");
  check(
    linked.owner.type === "thread" && linked.owner.threadId === worker.threadId,
    "The worker thread does not own the issue",
  );
  assertPrimaryUntouched();
  return {
    ...worker,
    cwd: thread.cwd,
    branch: worktree.branch,
    detail: `thread in ${worktree.branch.replace("refs/heads/", "")}; primary checkout unchanged`,
  };
}

function assertPrimaryUntouched() {
  const now = checkoutState(sandbox.scratch);
  for (const key of Object.keys(primaryBefore))
    check(
      now[key] === primaryBefore[key],
      `The primary checkout's ${key} changed: ${JSON.stringify(primaryBefore[key])} -> ${JSON.stringify(now[key])}`,
    );
}

async function expectWorkerDone(roder, worker) {
  await waitFor(
    "the worker's turn to end",
    async () => {
      const current = roderStore()
        .roders.find((entry) => entry.id === roder.id)
        ?.workers.find((entry) => entry.threadId === worker.threadId);
      return current?.state === "idle" && (await threadStatus(worker.threadId)) !== "running";
    },
    { timeoutMs: turnTimeout, intervalMs: 3000 },
  );
  const report = await lastAgentMessage(worker.threadId);
  // The report is the last "Status: ..." in the message. Some providers (claude-code) store a whole
  // turn as one message, so the worker's earlier narration comes before the report, and without a
  // line break. The detail says which shape it was, because supervision reads these lines.
  const statuses = [...report.matchAll(/Status: (done|blocked)\b/g)];
  const last = statuses.at(-1);
  check(
    last?.[1] === "done",
    `The worker's report has no final "Status: done": ${JSON.stringify(report.trim().slice(0, 80))}`,
  );
  const before = report.slice(0, last.index);
  const shape = !before.trim()
    ? 'report starts "Status: done"'
    : before.endsWith("\n")
      ? '"Status: done" starts a line, after earlier text in the same message'
      : '"Status: done" follows earlier text in the same message with no line break';
  const file = join(worker.cwd, "CONTRIBUTING.md");
  check(existsSync(file), "CONTRIBUTING.md is not in the worker's worktree");
  check(
    readFileSync(file, "utf8").trim() === "Contributions are welcome.",
    "CONTRIBUTING.md does not hold the requested line",
  );
  assertPrimaryUntouched();
  const committed = git(worker.cwd, ["log", "--format=%s", `${originMain}..HEAD`]);
  return `${shape}; CONTRIBUTING.md in the worktree (${committed ? "committed on the branch" : "not committed"})`;
}

// --- Step 7 (slice 7) -------------------------------------------------------------------------

async function expectSupervision(roder, issue, worker) {
  const tools = (await desktop("thread/read", { threadId: roder.threadId })).thread.externalTools ?? [];
  if (!tools.some((tool) => tool.name === "roder_events"))
    return { pending: "slice 7 (ZAP-13) is not merged: the Roder has no roder_events tool. Re-run after it merges." };
  check(worker, "No worker to supervise");
  const reported = await waitFor(
    "the worker's report on the issue",
    () =>
      issueStore()
        .issues.find((entry) => entry.id === issue.id)
        ?.activity.find(
          (entry) =>
            entry.actor.type === "thread" &&
            entry.actor.threadId === worker.threadId &&
            /Status: done/.test(entry.text ?? ""),
        ),
    { timeoutMs: minutes(2), intervalMs: 2000 },
  );
  // The report is an event; the entry's id is the event's id.
  const eventsFile = () => readJson(userDataFile("roders", "events", `${roder.id}.json`)).events;
  const event = await waitFor("the worker's event", () => eventsFile().find((entry) => entry.id === reported.id), {
    timeoutMs: 30_000,
  });
  check(event.kind === "settled" && event.threadId === worker.threadId, `Unexpected event ${JSON.stringify(event)}`);
  // A new Roder is paused, and a paused Roder keeps its events until it is resumed.
  const paused = roderStore().roders.find((entry) => entry.id === roder.id).enabled === false;
  if (paused) check(event.notified === false, "A paused Roder was woken with the event");
  await desktop("desktop/roders/update", { id: roder.id, enabled: true });
  await waitFor(
    "the Roder's Activity update turn",
    async () => new RegExp(`Activity update[^"]*${event.id}`).test(JSON.stringify(await history(roder.threadId))),
    { timeoutMs: turnTimeout, intervalMs: 3000 },
  );
  check(
    eventsFile().find((entry) => entry.id === event.id).notified,
    "The event was not marked delivered after the wake",
  );
  // Leave the Roder as the rest of the flow expects it: paused, with its wake finished.
  await waitFor(
    "the Roder to finish the Activity update",
    async () => (await threadStatus(roder.threadId)) !== "running",
    {
      timeoutMs: turnTimeout,
      intervalMs: 3000,
    },
  );
  if (paused) await desktop("desktop/roders/update", { id: roder.id, enabled: false });
  const reports = issueStore()
    .issues.find((entry) => entry.id === issue.id)
    .activity.filter((entry) => entry.id === event.id);
  check(reports.length === 1, `The report is on the issue ${reports.length} times`);
  return `report entry ${reported.id} on the issue, held while paused; resuming woke the Roder with one Activity update listing it`;
}

// --- Step 8 -----------------------------------------------------------------------------------

async function askAndAnswer(roder, issue, worker) {
  check(issue, "No issue to ask about");
  check(worker, "No worker to answer");
  await waitFor("the Roder to be idle", async () => (await threadStatus(roder.threadId)) !== "running", {
    timeoutMs: turnTimeout,
    intervalMs: 3000,
  });
  // The answer goes to the thread that held the issue when the Roder asked. The Roder may have taken
  // the issue itself while handling step 7; the user gives it back to the worker, so the question is tied to it.
  const registered = () =>
    roderStore()
      .roders.find((entry) => entry.id === roder.id)
      .workers.find((entry) => entry.threadId === worker.threadId);
  let before = issueStore().issues.find((entry) => entry.id === issue.id);
  const reassigned = registered() && !(before.owner.type === "thread" && before.owner.threadId === worker.threadId);
  if (reassigned) {
    await desktop("desktop/issues/update", { id: issue.id, owner: { type: "thread", threadId: worker.threadId } });
    before = issueStore().issues.find((entry) => entry.id === issue.id);
  }
  await sendToThread(roder.threadId, askRequest(issue.number));
  const asked = await waitFor(
    "the issue to wait on the user",
    () => {
      const current = issueStore().issues.find((entry) => entry.id === issue.id);
      return current.status === "needs_you" && current.owner.type === "user" && current;
    },
    { timeoutMs: turnTimeout, intervalMs: 2000 },
  );
  const question = asked.activity.findLast((entry) => entry.kind === "question");
  check(question, "askUser recorded no question");
  await waitFor("the Roder to be idle", async () => (await threadStatus(roder.threadId)) !== "running", {
    timeoutMs: turnTimeout,
    intervalMs: 3000,
  });

  await openRoderPage(roder, "Issues");
  await waitFor("the needs-you badge", () =>
    page.evaluate(() => Boolean(document.querySelector('[aria-label="1 need you"]'))),
  );
  await openIssueOnPage(issue);
  await waitFor("the answer box", () =>
    clickButton({ text: "Answer and hand back", within: tabPanel, dryRun: true, includeDisabled: true }),
  );
  await page.evaluate(
    (number) => document.querySelector(`article[aria-label="Issue #${number}"] textarea`).focus(),
    issue.number,
  );
  await page.insertText(answer);
  await sleep(300);
  await shot("08-answer-and-hand-back", rodersPage);
  await clickButton({ text: "Answer and hand back", within: tabPanel });
  const back = await waitFor(
    "the issue to go back",
    () => {
      const current = issueStore().issues.find((entry) => entry.id === issue.id);
      return current.status !== "needs_you" && current.owner.type !== "user" && current;
    },
    { timeoutMs: 30_000 },
  );
  check(
    back.activity.some((entry) => entry.actor.type === "user" && entry.text === answer),
    "The answer is not on the issue",
  );
  const owner = back.owner.type === "thread" ? "its worker thread" : "the Roder";
  // The answer hands the issue back to the thread that asked, else the newest linked thread, else the Roder.
  const expected =
    question.threadId && asked.threadIds.includes(question.threadId) ? question.threadId : asked.threadIds.at(-1);
  check(
    back.owner.type === "roder" || (back.owner.type === "thread" && back.owner.threadId === expected),
    `The issue went back to an unexpected owner ${JSON.stringify(back.owner)} (expected ${expected ?? "the Roder"}, before the question ${JSON.stringify(before.owner)})`,
  );
  const summary = `needs_you with the user as owner, then ${back.status} owned by ${owner} after the answer${reassigned ? " (the issue was given back to the worker before asking)" : ""}`;

  // Delivery: the answer comment carries its state, and the worker's thread gets the answer once.
  check(
    question.threadId === worker.threadId,
    `The question is tied to ${question.threadId ?? "no thread"}, not the worker ${worker.threadId}`,
  );
  const answerEntry = () =>
    issueStore()
      .issues.find((entry) => entry.id === issue.id)
      .activity.find((entry) => entry.actor.type === "user" && entry.text === answer);
  check(
    answerEntry().delivery?.threadId === worker.threadId,
    `The answer has no delivery to the worker: ${JSON.stringify(answerEntry().delivery)}`,
  );
  const held = registered()?.hold ?? (registered() ? null : "released");
  if (held) {
    const delivery = await waitFor(
      "the held answer",
      () => answerEntry().delivery?.state === "held" && answerEntry().delivery,
      { timeoutMs: 30_000 },
    );
    check(
      issueStore().issues.find((entry) => entry.id === issue.id).owner.type === "roder",
      "A held answer did not hand the issue to the Roder",
    );
    return `${summary}; the worker was ${held === "released" ? "released" : `held (${held})`}, so the answer was held: ${delivery.reason}`;
  }
  const userItems = async () =>
    ((await history(worker.threadId)).turns ?? [])
      .flatMap((turn) => turn.items ?? [])
      .filter((item) => /user/i.test(item.type ?? item.kind ?? "") && JSON.stringify(item).includes(answer));
  await waitFor("the answer in the worker's thread", async () => (await userItems()).length > 0, {
    timeoutMs: minutes(2),
    intervalMs: 2000,
  });
  await waitFor("the worker's answer turn to finish", () => answerEntry().delivery?.state === "answered", {
    timeoutMs: turnTimeout,
    intervalMs: 3000,
  });
  const delivered = (await userItems()).length;
  check(delivered === 1, `The answer reached the worker ${delivered} times`);
  const ledger = roderStore()
    .roders.find((entry) => entry.id === roder.id)
    .answers.filter((entry) => entry.id === answerEntry().id);
  check(ledger.length === 1 && ledger[0].state === "answered", `Unexpected answer ledger ${JSON.stringify(ledger)}`);
  await shot("08-answer-delivered", rodersPage);
  return `${summary}; the answer reached worker ${worker.threadId} once and its turn finished (delivery answered)`;
}

// --- Step 9 -----------------------------------------------------------------------------------

async function freshConversation(roder) {
  await waitFor("the Roder to be idle", async () => (await threadStatus(roder.threadId)) !== "running", {
    timeoutMs: turnTimeout,
    intervalMs: 3000,
  });
  const fingerprint = () => {
    const current = roderStore().roders.find((entry) => entry.id === roder.id);
    return {
      files: fileVersions(roder.id),
      issues: issueStore().issues.map((entry) => `${entry.id}:${entry.status}:${entry.activity.length}`),
      workers: current.workers.map((entry) => `${entry.threadId}:${entry.state}`),
    };
  };
  const before = fingerprint();
  await openRoderPage(roder, "Settings");
  await clickButton({ text: "Fresh conversation", within: tabPanel });
  const moved = await waitFor(
    "a new Roder thread",
    () => {
      const current = roderStore().roders.find((entry) => entry.id === roder.id);
      return current.threadId !== roder.threadId && current;
    },
    { timeoutMs: 60_000 },
  );
  check(moved.previousThreadIds.includes(roder.threadId), "The old thread is not in previousThreadIds");
  check(
    JSON.stringify(fingerprint()) === JSON.stringify(before),
    "Files, issues or workers changed with the fresh conversation",
  );
  const project = issueStore().projects.find((entry) => entry.roderThreadId === moved.threadId);
  check(project, "The board did not follow the Roder to its new thread");
  await waitFor("the previous conversation link", () =>
    page.evaluate(
      (selector) => /Previous conversations/.test(document.querySelector(selector)?.innerText ?? ""),
      tabPanel,
    ),
  );
  roder.previousThreadId = roder.threadId;
  roder.threadId = moved.threadId;
  return `${before.files.length} file versions, ${before.issues.length} issue(s) and ${before.workers.length} worker(s) unchanged; old thread listed`;
}

function fileVersions(roderId) {
  const dir = userDataFile("roders", "files", roderId);
  return readdirSync(dir)
    .filter((name) => name.endsWith(".md"))
    .flatMap((name) => readdirSync(join(dir, name)).map((version) => `${name}/${version}`))
    .sort();
}

// --- Step 9b ----------------------------------------------------------------------------------

/**
 * Quits the app and starts it again on the same sandbox, then reads the sidebar. The engine titles
 * a Roder's thread and a worker from their first messages, which start with the app's own text;
 * after a restart only the app's stored state can name them.
 */
async function restartAndCheckTitles(roder, issue, worker) {
  check(issue && worker, "No issue and worker to check the titles of");
  await restartApp();
  const current = issueStore().issues.find((entry) => entry.id === issue.id);
  const workerTitle = `#${current.number} ${current.title.replace(/\s+/g, " ").trim()}`;
  const previousTitle = `${roder.name} · Conversation 1`;
  const project = basename(sandbox.scratch);
  const groups = await waitFor(
    "the sidebar to list the Roder's threads under their titles",
    async () => {
      const listed = await sidebarGroups();
      const titles = listed.flatMap((group) => group.threads);
      return titles.includes(workerTitle) && titles.includes(previousTitle) && listed;
    },
    { timeoutMs: 60_000, intervalMs: 1000 },
  ).catch(async (error) => {
    throw new Error(`${error.message}; the sidebar lists ${JSON.stringify(await sidebarGroups())}`);
  });
  const worktreeGroups = groups.filter((group) => group.title.startsWith("worktree-"));
  check(
    !worktreeGroups.length,
    `The sidebar lists worktree projects: ${worktreeGroups.map((g) => g.title).join(", ")}`,
  );
  const home = groups.find((group) => group.title === project);
  check(home, `The sidebar has no ${project} project`);
  check(home.threads.includes(workerTitle), `The worker is not under ${project}: ${JSON.stringify(groups)}`);
  check(home.threads.includes(previousTitle), `The Roder's earlier thread is not under ${project}`);
  const marked = groups.flatMap((group) => group.threads).filter((title) => appText.test(title));
  check(!marked.length, `Sidebar titles carry the app's text: ${JSON.stringify(marked)}`);
  await page.evaluate(() =>
    document.querySelector('section[aria-label="Projects"]')?.parentElement?.setAttribute("data-e2e", "sidebar-lists"),
  );
  await shot("09b-sidebar-after-restart", '[data-e2e="sidebar-lists"]');

  // The Threads page lists every thread, the Roder's current one too.
  await page.evaluate(() => (location.hash = "#/threads"));
  const threadsPage = await waitFor(
    "the Threads page to list the Roder's thread",
    async () => {
      const text = await page.evaluate(() => document.body.innerText);
      return text.includes(workerTitle) && text.includes(roder.name) && text;
    },
    { timeoutMs: 30_000 },
  );
  check(!appText.test(threadsPage), "The Threads page shows the app's text in a title");
  check(!threadsPage.includes("Untitled thread"), "The Threads page lists an Untitled thread");
  return `relaunched on the same profile; "${workerTitle}" and "${previousTitle}" under ${project}, no worktree project, no app text in a title`;
}

async function restartApp() {
  // What the first app's processes hold open, before they go.
  const pids = [...new Set([...processTree(app.child.pid), ...processesMatching(sandbox.root)])];
  lsofHits.push(...openFilesUnder(pids, profileDirs));
  page?.close();
  page = undefined;
  await app.stop();
  await sleep(1500);
  cdpPort = await freePort();
  app = launchApp({ sandbox, cdpPort, logPath: join(outDir, "app-after-restart.log") });
  await connect();
}

/** The sidebar's projects, each with the titles of the threads it shows. */
function sidebarGroups() {
  return page.evaluate(() =>
    [...document.querySelectorAll('section[aria-label="Projects"] section')].map((group) => ({
      title: (group.querySelector('[aria-label^="New agent in "]')?.getAttribute("aria-label") ?? "").slice(
        "New agent in ".length,
      ),
      threads: [...group.querySelectorAll(".thread-row > button:first-of-type > span:first-child")].map((label) =>
        label.innerText.trim(),
      ),
    })),
  );
}

// --- Step 10 ----------------------------------------------------------------------------------

async function showTabs(roder, issue, worker) {
  const seen = [];
  const text = () => page.evaluate((selector) => document.querySelector(selector)?.innerText ?? "", tabPanel);
  await openRoderPage(roder, "Overview");
  if (issue) {
    // Overview counts issues by status and summarises the threads; titles are on the Issues tab.
    const status = issueStore().issues.find((entry) => entry.id === issue.id).status;
    const label = status.replaceAll("_", " ").replace(/^./, (first) => first.toUpperCase());
    const overview = await text();
    check(new RegExp(`${label}\\s+1\\b`).test(overview), `Overview does not count the issue under ${label}`);
    check(!worker || /\b1 (running|queued|stopped)\b/.test(overview), "Overview does not count the worker thread");
  }
  await shot("10-overview", rodersPage);
  seen.push("Overview");

  await openRoderPage(roder, "Issues");
  if (issue) {
    await openIssueOnPage(issue);
    const shown = await text();
    check(
      shown.includes(issue.title) && shown.includes("Done criteria"),
      "Issues does not show the issue and its done criteria",
    );
    check(shown.includes(answer), "Issues does not show the user's answer");
    if (worker) check(!shown.includes(worker.threadId), "Issues shows the worker's raw thread ID");
    check(!appText.test(shown), "Issues shows the app's text in a title");
  }
  await shot("10-issues", rodersPage);
  seen.push("Issues");

  await openRoderPage(roder, "Threads");
  if (worker) {
    const threads = await text();
    const branch = worker.branch.replace("refs/heads/", "");
    check(threads.includes(branch), `Threads does not show the worker's branch ${branch}`);
    check(threads.includes(`#${issue.number}`), "Threads does not show the worker's issue");
    check(!threads.includes("Untitled thread"), "Threads shows the worker as Untitled thread");
    check(!appText.test(threads), "Threads shows the app's text in a title");
  }
  await shot("10-threads", rodersPage);
  seen.push("Threads");

  await openRoderPage(roder, "Files");
  const files = await text();
  for (const name of ["INSTRUCTIONS.md", "AGENTS.md", "NOTES.md", "WORKERS.md", "DIGEST.md"])
    check(files.includes(name), `Files does not list ${name}`);
  await shot("10-files", rodersPage);
  seen.push("Files");
  return `${seen.join(", ")} checked; screenshots in ${outDir}`;
}

// --- Page helpers -----------------------------------------------------------------------------

function desktop(method, params) {
  return page.evaluate((m, p) => window.roderDesktop.request(m, p), method, params);
}

async function threadStatus(threadId) {
  const status = (await desktop("thread/read", { threadId })).thread.status;
  return typeof status === "string" ? status : status?.type;
}

async function history(threadId) {
  return (await desktop("thread/history/read", { threadId })).thread;
}

/** The text of the thread's last assistant message. */
async function lastAgentMessage(threadId) {
  const thread = await history(threadId);
  const items = (thread.turns ?? []).flatMap((turn) => turn.items ?? []);
  const messages = items.filter((item) => /agent|assistant/i.test(item.type ?? item.kind ?? ""));
  const last = messages.at(-1);
  check(last, "The thread has no assistant message");
  return typeof last.text === "string" ? last.text : JSON.stringify(last);
}

/** Tool calls the engine asked the desktop to run for a thread, from the app's own event log. */
async function toolCalls(threadId, name) {
  const events = await page.evaluate(() => window.roderDesktop.appServerEvents());
  return events
    .filter((event) => event.method === "thread/toolExecutionRequested" && event.payload?.threadId === threadId)
    .map((event) => ({
      ...event.payload.call,
      // The matching thread/toolExecutionResolved says whether the desktop refused the call.
      refused: events.some(
        (other) =>
          other.method === "thread/toolExecutionResolved" &&
          other.payload?.requestId === event.payload.requestId &&
          other.payload?.isError === true,
      ),
    }))
    .filter((call) => call.name === name);
}

function actionOf(call) {
  const action = call.arguments?.action;
  if (typeof action !== "string") return action;
  try {
    return JSON.parse(action);
  } catch {
    return undefined;
  }
}

/** Clicks the first enabled button matching a label or text. With dryRun it only reports. */
async function clickButton({ label, text, within, dryRun = false, includeDisabled = false }) {
  const pattern = text instanceof RegExp ? { source: text.source, flags: text.flags } : null;
  const found = await page.evaluate(
    (query) => {
      const root = query.within ? document.querySelector(query.within) : document;
      if (!root) return false;
      const matches = (button) => {
        if (query.label) return button.getAttribute("aria-label") === query.label;
        const content = button.innerText.trim();
        return query.pattern
          ? new RegExp(query.pattern.source, query.pattern.flags).test(content)
          : content.includes(query.text);
      };
      const button = [...root.querySelectorAll('button, [role="tab"], a')].find(
        (entry) => matches(entry) && (query.includeDisabled || !entry.disabled),
      );
      if (!button) return false;
      if (!query.dryRun) button.click();
      return true;
    },
    { label, text: pattern ? null : text, pattern, within, dryRun, includeDisabled },
  );
  if (!found && !dryRun) throw new Error(`No button ${label ? `labelled "${label}"` : `with text ${text}`}`);
  return found;
}

async function openRoderPage(roder, tab) {
  await page.evaluate(() => (location.hash = "#/roders"));
  await waitFor("the Roders page", () =>
    page.evaluate(() => {
      const heading = [...document.querySelectorAll("h1")].find((entry) => entry.innerText.trim() === "Roders");
      const root = heading?.closest("header")?.parentElement;
      root?.setAttribute("data-e2e", "roders-page");
      return Boolean(root);
    }),
  );
  const open = () =>
    page.evaluate(
      (name) => Boolean(document.querySelector(`[role="tablist"][aria-label="${name} sections"]`)),
      roder.name,
    );
  if (!(await open())) {
    await waitFor("the Roder in the list", () => clickButton({ text: roder.name, within: `${rodersPage} ul` }));
    await waitFor("the Roder's tabs", open);
  }
  const selected = () =>
    page.evaluate((name) => {
      const entry = [...document.querySelectorAll('[role="tab"]')].find((item) =>
        item.innerText.trim().startsWith(name),
      );
      return entry?.getAttribute("aria-selected") === "true";
    }, tab);
  if (!(await selected())) await clickButton({ text: tab, within: '[role="tablist"]' });
  await waitFor(`the ${tab} tab`, selected);
  await sleep(400);
}

async function openIssueOnPage(issue) {
  const shown = () =>
    page.evaluate((number) => Boolean(document.querySelector(`article[aria-label="Issue #${number}"]`)), issue.number);
  if (await shown()) return;
  await clickButton({ text: issue.title, within: tabPanel });
  await waitFor(`issue #${issue.number}`, shown);
}

/**
 * Saves a screenshot cropped to one element, so nothing but the scratch data is in the picture
 * (the sidebar and the title bar are left out).
 */
async function shot(name, selector = "body") {
  const clip = await page.evaluate((query) => {
    const element = document.querySelector(query);
    if (!element) return null;
    const box = element.getBoundingClientRect();
    return {
      x: Math.max(0, box.x),
      y: Math.max(0, box.y),
      width: Math.min(box.width, innerWidth),
      height: Math.min(box.height, innerHeight),
    };
  }, selector);
  if (!clip || clip.width < 1 || clip.height < 1) return;
  const path = join(outDir, `${name}.png`);
  writeFileSync(path, await page.screenshot(clip));
  screenshots.push(`${name}.png`);
}

// --- Report -----------------------------------------------------------------------------------

function writeReport(e2ePids) {
  const processCount = e2ePids.length;
  const profilesAfter = Object.fromEntries(profileDirs.map((dir) => [dir, snapshotDir(dir)]));
  // Which of the user's own apps writes each profile: the release app, a live-reload `pnpm dev`
  // from another checkout, and the packaged dev build (which is also named "Roder Dev.app").
  const owners = {
    Roder: "/Roder.app/Contents/MacOS/Roder",
    "Roder Dev": "Electron.app/Contents/MacOS/Electron",
    "Roder Dev Build": "/Roder Dev.app/Contents/MacOS/Roder Dev",
  };
  const running = (name) => processesMatching(owners[name]).some((pid) => !e2ePids.includes(pid));
  const profileRows = profileDirs.map((dir) => {
    const name = dir.split("/").pop();
    const before = profilesBefore[dir];
    const after = profilesAfter[dir];
    const same = before.listingSha256 === after.listingSha256;
    const userApp = running(name);
    return { name, before, after, same, userApp };
  });
  const authAfter = snapshotDir(authDir);
  const authSame = authBefore.listingSha256 === authAfter.listingSha256;
  const summary = {
    startedAt,
    finishedAt: new Date().toISOString(),
    model: `${modelProvider}:${modelId}`,
    reasoning: usedReasoning,
    results,
    bugs,
    screenshots,
    profileRows,
    lsofHits,
    processCount,
  };
  writeFileSync(join(outDir, "report.json"), `${JSON.stringify(summary, null, 2)}\n`);

  const lines = [
    "# Roders e2e run",
    "",
    `Started ${startedAt}, model \`${modelProvider}:${modelId}\`${usedReasoning ? ` (${usedReasoning})` : ""}.`,
    "",
    "| Step | What | Result | Detail |",
    "| --- | --- | --- | --- |",
    ...results.map(
      (row) =>
        `| ${row.step} | ${row.title} | ${row.status} | ${row.detail.replaceAll("|", "\\|").replaceAll(sandbox.root, "<sandbox>")} |`,
    ),
    "",
    "## Real profiles",
    "",
    "File metadata only (relative path, size, modification time), hashed. No file content was read.",
    "",
    "| Profile | Files before | Files after | Newest change before | Newest change after | Listing | One of the user's own apps is using it |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...profileRows.map(
      (row) =>
        `| ${row.name} | ${row.before.entries} | ${row.after.entries} | ${row.before.newestMtime ?? "-"} | ${row.after.newestMtime ?? "-"} | ${row.same ? "identical" : "changed"} | ${row.userApp ? "yes" : "no"} |`,
    ),
    "",
    `Engine sign-in store (linked, see docs/roders-e2e.md): ${authSame ? "identical before and after" : "changed: the engine refreshed a token, as the normal app does"}.`,
    "",
    `Open files of the ${processCount} e2e app processes under those directories: ${lsofHits.length ? lsofHits.join(", ") : "none"}.`,
    "",
  ];
  writeFileSync(join(outDir, "report.md"), `${lines.join("\n")}\n`);
  console.log(`\n${lines.join("\n")}\nReport: ${join(outDir, "report.md")}`);
  if (lsofHits.length) failed = true;
}

function parseArgs(argv) {
  const parsed = {};
  for (let index = 0; index < argv.length; index += 1) {
    const name = argv[index];
    if (!name.startsWith("--")) throw new Error(`Unexpected argument ${name}`);
    const key = name.slice(2);
    const next = argv[index + 1];
    if (next === undefined || next.startsWith("--")) parsed[key] = true;
    else {
      parsed[key] = next;
      index += 1;
    }
  }
  return parsed;
}

/**
 * Runs the whole flow once per model, each in its own sandbox and app, and writes one report with
 * a pass or fail per step and model. Returns the exit code.
 */
async function runEachModel(list) {
  mkdirSync(outDir, { recursive: true });
  const runs = [];
  for (const model of list) {
    const dir = join(outDir, model.replaceAll(/[^A-Za-z0-9.-]+/g, "-"));
    rmSync(dir, { recursive: true, force: true });
    console.log(`\n=== ${model} ===`);
    const passThrough = process.argv
      .slice(2)
      .filter(
        (arg, at, all) =>
          !["--models", "--model", "--out"].includes(arg) && !["--models", "--model", "--out"].includes(all[at - 1]),
      );
    const child = spawnSync(
      process.execPath,
      [fileURLToPath(import.meta.url), ...passThrough, "--models", model, "--out", dir],
      {
        stdio: "inherit",
      },
    );
    const reportPath = join(dir, "report.json");
    runs.push({
      model,
      dir,
      exit: child.status,
      report: existsSync(reportPath) ? JSON.parse(readFileSync(reportPath, "utf8")) : null,
    });
  }
  const steps = runs.find((run) => run.report)?.report.results.filter((row) => row.step !== "-") ?? [];
  const cell = (run, step) => run.report?.results.find((row) => row.step === step)?.status ?? "not run";
  const lines = [
    "# Roders e2e run, by model",
    "",
    `| Step | What | ${runs.map((run) => `\`${run.model}\``).join(" | ")} |`,
    `| --- | --- | ${runs.map(() => "---").join(" | ")} |`,
    ...steps.map((row) => `| ${row.step} | ${row.title} | ${runs.map((run) => cell(run, row.step)).join(" | ")} |`),
    `| | **Run** | ${runs.map((run) => (run.exit === 0 ? "**pass**" : "**fail**")).join(" | ")} |`,
    "",
    ...runs.flatMap((run) => {
      const failures = run.report?.results.filter((row) => row.status === "fail") ?? [];
      if (!failures.length && run.report) return [];
      return [
        `## ${run.model}`,
        "",
        ...(run.report ? failures.map((row) => `- Step ${row.step}: ${row.detail}`) : ["- The run wrote no report."]),
        "",
      ];
    }),
    `Each model's own report, screenshots and app log are in its folder under ${outDir}.`,
    "",
  ];
  writeFileSync(join(outDir, "report.md"), `${lines.join("\n")}\n`);
  console.log(`\n${lines.join("\n")}`);
  return runs.every((run) => run.exit === 0) ? 0 : 1;
}
