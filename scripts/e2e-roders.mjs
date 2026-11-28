#!/usr/bin/env node
// End-to-end run of the Roders flow in the real desktop app, with the real engine and a real
// model, against a throwaway profile and a scratch git repository. See docs/roders-e2e.md.
//
//   node scripts/e2e-roders.mjs [--out <dir>] [--model <provider>:<model>] [--reasoning <effort>]
//                               [--auth-dir <dir>] [--stop-after <step>] [--keep-open] [--keep-temp]
//
// It asserts on state (the issue store, the Roder registry, git), never on the model's wording.

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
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
const [modelProvider, modelId] = (args.model ?? "codex:gpt-6.2-astra").split(":");
const reasoning = args.reasoning ?? "low";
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

/** @type {{ step: string; title: string; status: "pass" | "fail" | "pending" | "skipped"; detail: string }[]} */
const results = [];
const bugs = [];
const screenshots = [];
let failed = false;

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

const sandbox = createSandbox({ authDir });
const cdpPort = await freePort();
const primaryBefore = checkoutState(sandbox.scratch);
const originMain = git(sandbox.scratch, ["rev-parse", "origin/main"]);
console.log(`Sandbox: ${sandbox.root}`);
console.log(`Model: ${modelProvider}:${modelId} (${reasoning}), sign-in store linked from ${authDir}`);

const app = launchApp({ sandbox, cdpPort, logPath: join(outDir, "app.log") });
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
  lsofHits = openFilesUnder(pids, profileDirs);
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
    ["8", "askUser, then Answer and hand back from the Roder page", async () => askAndAnswer(roder, issue)],
    ["9", "Fresh conversation keeps files, issues and workers", async () => freshConversation(roder)],
    ["10", "The Roder page tabs show the state", async () => showTabs(roder, issue, worker)],
  ];
  for (const [step, title, body] of steps) {
    if (Number(step) > stopAfter) {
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
  return roder;
}

/** Picks the configured model in the dialog when it is not already selected. */
async function chooseModel() {
  const models = (await desktop("model/list", {})).models;
  const model = models.find((entry) => entry.id === modelId && entry.modelProvider === modelProvider);
  check(model, `The engine has no model ${modelProvider}:${modelId}. Pass --model <provider>:<model>.`);
  const shown = await page.evaluate(() => document.querySelector('[role="dialog"]').innerText);
  check(
    shown.includes(model.name),
    `The dialog preselects another model than ${model.name}. Pick it by hand or pass --model for the preselected one.`,
  );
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
  return {
    ...issue,
    detail: `#${issue.number} "${issue.title}" with doneCriteria (${issue.doneCriteria.length} chars)`,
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
  check(
    /^Status: done\b/.test(report.trim()),
    `The worker's report starts ${JSON.stringify(report.trim().slice(0, 60))}`,
  );
  const file = join(worker.cwd, "CONTRIBUTING.md");
  check(existsSync(file), "CONTRIBUTING.md is not in the worker's worktree");
  check(
    readFileSync(file, "utf8").trim() === "Contributions are welcome.",
    "CONTRIBUTING.md does not hold the requested line",
  );
  assertPrimaryUntouched();
  const committed = git(worker.cwd, ["log", "--format=%s", `${originMain}..HEAD`]);
  return `report starts "Status: done"; CONTRIBUTING.md in the worktree (${committed ? "committed on the branch" : "not committed"})`;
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
  await waitFor(
    "the Roder's Activity update turn",
    async () => /Activity update/.test(JSON.stringify(await history(roder.threadId))),
    { timeoutMs: turnTimeout, intervalMs: 3000 },
  );
  return `report entry ${reported.id} on the issue; the Roder's thread got an Activity update`;
}

// --- Step 8 -----------------------------------------------------------------------------------

async function askAndAnswer(roder, issue) {
  check(issue, "No issue to ask about");
  await waitFor("the Roder to be idle", async () => (await threadStatus(roder.threadId)) !== "running", {
    timeoutMs: turnTimeout,
    intervalMs: 3000,
  });
  const before = issueStore().issues.find((entry) => entry.id === issue.id);
  await sendToThread(roder.threadId, askRequest(issue.number));
  const asked = await waitFor(
    "the issue to wait on the user",
    () => {
      const current = issueStore().issues.find((entry) => entry.id === issue.id);
      return current.status === "needs_you" && current.owner.type === "user" && current;
    },
    { timeoutMs: turnTimeout, intervalMs: 2000 },
  );
  check(
    asked.activity.some((entry) => entry.kind === "question"),
    "askUser recorded no question",
  );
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
  check(
    JSON.stringify(back.owner) === JSON.stringify(before.owner) || back.owner.type === "roder",
    `The issue went back to an unexpected owner ${JSON.stringify(back.owner)}`,
  );
  return `needs_you with the user as owner, then ${back.status} owned by ${owner} after the answer`;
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
    .map((event) => event.payload.call)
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
    reasoning,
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
    `Started ${startedAt}, model \`${modelProvider}:${modelId}\` (${reasoning}).`,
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
