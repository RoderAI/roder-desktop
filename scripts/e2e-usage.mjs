#!/usr/bin/env node
// End-to-end check of Settings > Usage in the real desktop app, against a throwaway profile and
// synthetic Claude Code and Codex session logs. No model is called. See docs/usage.md.
//
//   node scripts/e2e-usage.mjs [--out <dir>] [--keep-open] [--keep-temp]
//                              [--claude-projects <dir>] [--codex-sessions <dir>] [--real-logins]
//
// The page's numbers are compared with totals this script works out itself from the logs it
// wrote. With --claude-projects or --codex-sessions the sandbox links those log folders instead
// (they are only read), the comparison is skipped, and the screenshots show real usage: keep
// them out of the repository.
//
// Plan limits come from a fixture (no login is read and nothing is sent). With --real-logins the
// sandbox links the real Claude Code Keychain and Codex auth.json instead, so the page asks
// Anthropic and OpenAI for the real plan windows: those screenshots are local only too.

import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { CdpSession, listPageTargets, sleep, waitFor } from "./lib/cdp.mjs";
import {
  createSandbox,
  freePort,
  launchApp,
  openFilesUnder,
  processTree,
  processesMatching,
  realProfileDirs,
  snapshotDir,
} from "./lib/e2e-sandbox.mjs";
import { repoRoot } from "./lib/roder-distro.mjs";

const args = parseArgs(process.argv.slice(2));
const outDir = resolve(args.out ?? join(repoRoot, ".qa", "usage-e2e"));
const realLogs = {
  claude: args["claude-projects"] ? resolve(args["claude-projects"]) : null,
  codex: args["codex-sessions"] ? resolve(args["codex-sessions"]) : null,
};
const synthetic = !realLogs.claude && !realLogs.codex;
const realLogins = args["real-logins"] === true;
const realHome = homedir();
/** Reset times in the plan limits fixture count from here, so a rewrite keeps the same windows. */
const fixtureNow = Date.now();
let planLimitsCheckedAt = 0;
const page$ = "[data-usage-page]";
const minutes = (n) => n * 60_000;

const results = [];
let failed = false;
function record(title, status, detail = "") {
  results.push({ title, status, detail });
  console.log(`[${status.toUpperCase()}] ${title}${detail ? `: ${detail}` : ""}`);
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

const profileDirs = realProfileDirs();
const logsBefore = Object.fromEntries(
  Object.values(realLogs)
    .filter(Boolean)
    .map((dir) => [dir, snapshotDir(dir)]),
);

const sandbox = createSandbox({
  authDir: null,
  keychainDir: realLogins ? join(realHome, "Library", "Keychains") : null,
});
if (realLogins) linkRealLogins();
else process.env.RODER_DESKTOP_PLAN_LIMITS_FIXTURE = writePlanLimitsFixture();
const projects = {
  scratch: sandbox.scratch,
  atlas: join(sandbox.home, "projects", "atlas-api"),
  notes: join(sandbox.home, "projects", "field-notes"),
};
const now = Date.now();
const fixture = synthetic ? writeSyntheticLogs() : linkRealLogs();
const cdpPort = await freePort();
console.log(`Sandbox: ${sandbox.root}`);
const app = launchApp({ sandbox, cdpPort, logPath: join(outDir, "app.log") });
let page;

try {
  await run();
} catch (error) {
  console.error(error);
  record("Run aborted", "fail", String(error.message ?? error));
} finally {
  if (args["keep-open"]) {
    writeFileSync(join(outDir, "session.json"), JSON.stringify({ sandbox, cdpPort, projects }, null, 2));
    console.log(`App left running (CDP port ${cdpPort}). Stop it with Ctrl-C.`);
    await new Promise((done) => process.once("SIGINT", done));
  }
  // What the app's processes hold open, while they are still alive.
  const pids = [...new Set([...processTree(app.child.pid), ...processesMatching(sandbox.root)])];
  const openInProfiles = openFilesUnder(pids, profileDirs);
  page?.close();
  await app.stop();
  record(
    "The app under test opened nothing in the real app profiles",
    openInProfiles.length ? "fail" : "pass",
    openInProfiles.join(", "),
  );
  if (!synthetic) {
    const unchanged = Object.entries(logsBefore).every(
      ([dir, was]) => snapshotDir(dir).listingSha256 === was.listingSha256,
    );
    // A CLI running elsewhere may append to its own logs during the run.
    record(
      "The linked logs",
      unchanged ? "pass" : "pending",
      unchanged ? "unchanged" : "changed while the run was open; the app opens them read-only",
    );
  }
  if (!args["keep-temp"]) rmSync(sandbox.root, { recursive: true, force: true });
  writeFileSync(join(outDir, "report.json"), JSON.stringify({ synthetic, results }, null, 2));
  writeFileSync(
    join(outDir, "report.md"),
    `# Usage page end-to-end run\n\n${synthetic ? "Synthetic logs." : "Linked real logs: local only."}\n\n| Check | Result | Detail |\n| --- | --- | --- |\n${results
      .map((entry) => `| ${entry.title} | ${entry.status} | ${entry.detail.replaceAll("|", "\\|")} |`)
      .join("\n")}\n`,
  );
  console.log(`Report and screenshots: ${outDir}`);
}
process.exit(failed ? 1 : 0);

// --- Logs -------------------------------------------------------------------------------------

/** A small deterministic generator, so every run writes the same shape of history. */
function random(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function localDayStart(time, offsetDays = 0) {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offsetDays).getTime();
}

/**
 * Writes 100 days of Claude Code and Codex logs under the sandbox home and returns every
 * response as plain numbers, which `expected` sums without using any of the app's code.
 */
function writeSyntheticLogs() {
  const next = random(20261128);
  const between = (low, high) => Math.floor(low + next() * (high - low));
  const responses = [];
  const files = new Map();
  const append = (path, line) => files.set(path, `${files.get(path) ?? ""}${JSON.stringify(line)}\n`);
  const claudeModels = ["claude-sonnet-4-5-20250929", "claude-opus-4-7"];
  const projectPaths = Object.values(projects);

  for (let daysAgo = 99; daysAgo >= 0; daysAgo -= 1) {
    const dayStart = localDayStart(now, -daysAgo);
    // Busier in recent weeks, with a quiet day now and then.
    const sessions = daysAgo % 11 === 5 ? 0 : between(1, daysAgo < 14 ? 5 : 3);
    for (let index = 0; index < sessions; index += 1) {
      const codex = next() < 0.4;
      const cwd = projectPaths[between(0, projectPaths.length)];
      const sessionId = `${codex ? "codex" : "claude"}-${String(daysAgo).padStart(3, "0")}-${index}`;
      const first = daysAgo === 0 ? now - 3 * 60 * 60 * 1000 : dayStart + between(8, 18) * 60 * 60 * 1000;
      const count = between(2, 9);
      const date = new Date(first);
      const path = codex
        ? join(
            sandbox.home,
            ".codex",
            "sessions",
            String(date.getFullYear()),
            String(date.getMonth() + 1).padStart(2, "0"),
            String(date.getDate()).padStart(2, "0"),
            `rollout-${sessionId}.jsonl`,
          )
        : join(sandbox.home, ".claude", "projects", cwd.replaceAll("/", "-"), `${sessionId}.jsonl`);
      const total = { input: 0, cached: 0, output: 0, reasoning: 0, all: 0 };
      if (codex) {
        append(path, { timestamp: iso(first - 1000), type: "session_meta", payload: { id: sessionId, cwd } });
        append(path, { timestamp: iso(first - 500), type: "turn_context", payload: { cwd, model: "gpt-5.1-codex" } });
      }
      for (let turn = 0; turn < count; turn += 1) {
        const at = first + turn * 90_000;
        if (codex) {
          const cached = between(20_000, 400_000);
          const input = cached + between(500, 20_000);
          const reasoning = between(0, 3_000);
          const output = reasoning + between(100, 6_000);
          const last = usage(input, cached, output, reasoning);
          total.input += input;
          total.cached += cached;
          total.output += output;
          total.reasoning += reasoning;
          const event = {
            timestamp: iso(at),
            type: "event_msg",
            payload: {
              type: "token_count",
              info: {
                total_token_usage: usage(total.input, total.cached, total.output, total.reasoning),
                last_token_usage: last,
              },
            },
          };
          append(path, event);
          // Codex repeats the event when only the rate limits change. It is one response.
          if (turn % 4 === 1) append(path, { ...event, timestamp: iso(at + 2000) });
          responses.push({
            source: "codex",
            sessionId,
            cwd,
            at,
            model: "gpt-5.1-codex",
            input: input - cached,
            cacheRead: cached,
            cacheWrite: 0,
            output: output - reasoning,
            reasoning,
          });
        } else {
          const model = claudeModels[next() < 0.3 ? 1 : 0];
          const tokens = {
            input: between(5, 4_000),
            cacheRead: between(10_000, 900_000),
            cacheWrite: between(0, 30_000),
            output: between(50, 9_000),
          };
          const line = (output) => ({
            type: "assistant",
            sessionId,
            cwd,
            timestamp: iso(at),
            requestId: `req_${sessionId}_${turn}`,
            message: {
              id: `msg_${sessionId}_${turn}`,
              model,
              role: "assistant",
              usage: {
                input_tokens: tokens.input,
                output_tokens: output,
                cache_read_input_tokens: tokens.cacheRead,
                cache_creation_input_tokens: tokens.cacheWrite,
              },
            },
          });
          // A response is logged once per content block; the last line has the final count.
          if (turn % 3 === 0) append(path, line(Math.floor(tokens.output / 4)));
          append(path, line(tokens.output));
          responses.push({ source: "claude-code", sessionId, cwd, at, model, ...tokens, reasoning: 0 });
        }
      }
    }
  }
  for (const [path, content] of files) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  for (const path of projectPaths) mkdirSync(path, { recursive: true });
  return { responses, files: files.size };
}

function usage(input, cached, output, reasoning) {
  return {
    input_tokens: input,
    cached_input_tokens: cached,
    output_tokens: output,
    reasoning_output_tokens: reasoning,
    total_tokens: input + output,
  };
}

function iso(time) {
  return new Date(time).toISOString();
}

/** Links real log folders into the sandbox home. They are opened read-only by the app. */
function linkRealLogs() {
  for (const [kind, target] of Object.entries(realLogs)) {
    if (!target) continue;
    check(existsSync(target), `${target} does not exist`);
    const link =
      kind === "claude" ? join(sandbox.home, ".claude", "projects") : join(sandbox.home, ".codex", "sessions");
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(target, link, "dir");
  }
  return { responses: [], files: 0 };
}

/** The logins the CLIs keep, linked (never copied) so the page reads them in place. */
function linkRealLogins() {
  for (const [from, to] of [
    [join(realHome, ".codex", "auth.json"), join(sandbox.home, ".codex", "auth.json")],
    [join(realHome, ".claude", ".credentials.json"), join(sandbox.home, ".claude", ".credentials.json")],
  ]) {
    if (!existsSync(from)) continue;
    mkdirSync(dirname(to), { recursive: true });
    symlinkSync(from, to, "file");
  }
}

/** Canned provider replies for the plan limits section. */
function writePlanLimitsFixture(overrides = {}) {
  const now = fixtureNow;
  const fixture = {
    claudePlan: "Max 20×",
    claude: {
      five_hour: { utilization: 42, resets_at: new Date(now + minutes(134)).toISOString() },
      seven_day: { utilization: 63, resets_at: new Date(now + minutes(60 * 24 * 3 + 300)).toISOString() },
    },
    codex: {
      plan_type: "plus",
      rate_limit: {
        primary_window: {
          used_percent: 18,
          limit_window_seconds: 18_000,
          reset_at: Math.round((now + minutes(200)) / 1000),
        },
        secondary_window: {
          used_percent: 84,
          limit_window_seconds: 604_800,
          reset_at: Math.round((now + minutes(60 * 24 * 5)) / 1000),
        },
      },
    },
    ...overrides,
  };
  const path = join(sandbox.root, "plan-limits-fixture.json");
  writeFileSync(path, JSON.stringify(fixture));
  return path;
}

/** The totals the page must show for a period, from the generated responses alone. */
function expected(periodDays, projectPath = null) {
  const prices = Object.fromEntries(
    JSON.parse(readFileSync(join(repoRoot, "src", "data", "openrouter-pricing.json"), "utf8")).models.map((model) => [
      model.id,
      model.pricing,
    ]),
  );
  const catalogId = {
    "claude-sonnet-4-5-20250929": "anthropic/claude-sonnet-4.5",
    "claude-opus-4-7": "anthropic/claude-opus-4.7",
    "gpt-5.1-codex": "openai/gpt-5.1-codex",
  };
  const since = localDayStart(now, 1 - periodDays);
  const rows = fixture.responses.filter(
    (row) => row.at >= since && (!projectPath || row.cwd === projectPath || row.cwd.startsWith(`${projectPath}/`)),
  );
  const sum = (pick, list = rows) => list.reduce((total, row) => total + pick(row), 0);
  const cost = (row) => {
    const price = prices[catalogId[row.model]];
    return (
      row.input * Number(price.prompt) +
      (row.output + row.reasoning) * Number(price.completion) +
      row.cacheRead * Number(price.input_cache_read ?? price.prompt) +
      row.cacheWrite * Number(price.input_cache_write ?? price.prompt)
    );
  };
  const all = (row) => row.input + row.output + row.cacheRead + row.cacheWrite + row.reasoning;
  const bySource = (source) => rows.filter((row) => row.source === source);
  return {
    records: rows.length,
    sessions: new Set(rows.map((row) => row.sessionId)).size,
    tokens: sum(all),
    input: sum((row) => row.input),
    output: sum((row) => row.output + row.reasoning),
    cacheRead: sum((row) => row.cacheRead),
    cost: sum(cost),
    claudeCost: sum(cost, bySource("claude-code")),
    codexCost: sum(cost, bySource("codex")),
    claudeTokens: sum(all, bySource("claude-code")),
    codexTokens: sum(all, bySource("codex")),
  };
}

// --- The page's own formats, restated here so the comparison does not import the app ----------

function money(value) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);
}

function compact(value) {
  const units = [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ];
  let index = units.findIndex(([base]) => value >= base);
  if (index === -1) return String(value);
  if (Math.round((value * 10) / units[index][0]) >= 10_000 && index > 0) index -= 1;
  const tenths = Math.round((value * 10) / units[index][0]);
  return `${Math.floor(tenths / 10)}${tenths % 10 ? `.${tenths % 10}` : ""}${units[index][1]}`;
}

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

  // The scratch project is the "Current" project: opening a thread in it selects it. The thread
  // is empty, so no model is called.
  const threadId = await page.evaluate(async (path) => {
    const { workspace } = await window.roderDesktop.request("workspace/create", {
      roots: [{ path }],
      defaultRootPath: path,
    });
    const started = await window.roderDesktop.request("thread/start", {
      workspaceId: workspace.id,
      rootId: workspace.defaultRootId,
      ephemeral: false,
    });
    return started.thread?.id ?? started.threadId ?? started.id;
  }, projects.scratch);
  check(threadId, "The engine did not start a thread in the scratch project");
  await page.send("Page.reload");
  await waitFor("the app after reload", () =>
    page.evaluate(async () => Boolean(window.roderDesktop) && (await window.roderDesktop.status()).state === "ready"),
  );
  await page.evaluate((id) => (location.hash = `#/threads/${id}`), threadId);
  await waitFor(
    "the scratch thread",
    () => page.evaluate(() => document.body.innerText.includes("roders-e2e-scratch")),
    { timeoutMs: minutes(1) },
  );

  await step("Settings > Usage opens with the 7-day report for all projects", async () => {
    await page.evaluate(() => (location.hash = "#/settings/usage"));
    await waitFor("the usage page", () => read().then((state) => state?.total && !state.loading), {
      timeoutMs: minutes(2),
    });
    const state = await read();
    check(state.heading === "Usage", `The heading is "${state.heading}"`);
    check(state.scope === "All projects", `The scope label is "${state.scope}"`);
    check(state.pressed.includes("7D") && state.pressed.includes("Cost"), `Pressed: ${state.pressed.join(", ")}`);
    await shot("01-usage-7d-cost");
    return compare(state, expected(7), "cost");
  });

  await step("Tokens shows processed tokens by source", async () => {
    await press("Tokens");
    const state = await settled((next) => next.caption === "PROCESSED TOKENS");
    await shot("02-usage-7d-tokens");
    return compare(state, expected(7), "tokens");
  });

  await step("Hovering the chart shows that day's breakdown", async () => {
    const box = await page.evaluate(() => {
      const bounds = document.querySelector("[data-usage-chart]").getBoundingClientRect();
      return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
    });
    // The fifth of seven days.
    await page.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: box.x + (box.width * 4) / 6,
      y: box.y + box.height / 2,
    });
    const text = await waitFor("the breakdown", () =>
      page.evaluate(() => {
        const text = document.querySelector("[data-usage-chart-breakdown]")?.textContent ?? "";
        return text.includes("Hover the chart") ? null : text;
      }),
    );
    await shot("03-usage-chart-hover");
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
    if (!synthetic) return "shown";
    const day = localDayStart(now, -2);
    const rows = fixture.responses.filter((row) => row.at >= day && row.at < localDayStart(day, 1));
    const input = compact(rows.reduce((total, row) => total + row.input, 0));
    check(text.includes(`Input${input}`), `The breakdown "${text}" does not show ${input} input tokens`);
    return text;
  });

  for (const days of [30, 90]) {
    await step(`${days}D reports the last ${days} days`, async () => {
      await press("Cost");
      await press(`${days}D`);
      const state = await settled((next) => next.pressed.includes(`${days}D`) && next.caption.includes("COST"));
      await shot(`04-usage-${days}d-cost`);
      return compare(state, expected(days), "cost");
    });
  }

  await step("Current limits the report to the active project", async () => {
    await press("7D");
    await press("Current");
    const state = await settled((next) => next.scope !== "All projects" && next.pressed.includes("7D"));
    check(state.scope === "roders-e2e-scratch", `The scope label is "${state.scope}"`);
    await shot("05-usage-current-project");
    return compare(state, expected(7, projects.scratch), "cost");
  });

  await step("The sections below the chart show limits, breakdowns and sessions", async () => {
    await press("All projects");
    const state = await settled((next) => next.scope === "All projects");
    for (const section of ["limits", "breakdown", "sessions", "sources"]) {
      check(state.sections.includes(section), `The ${section} section is missing`);
    }
    await press("Projects");
    const projectRows = await waitFor("the project rows", () =>
      page.evaluate(() => [...document.querySelectorAll("[data-usage-row]")].map((row) => row.dataset.usageRow)),
    );
    if (synthetic) {
      const want = [
        ...new Set(fixture.responses.filter((row) => row.at >= localDayStart(now, -6)).map((row) => row.cwd)),
      ];
      check(
        want.every((path) => projectRows.includes(path)) && projectRows.length === want.length,
        `Project rows ${projectRows.join(", ")} are not ${want.join(", ")}`,
      );
    }
    await page.evaluate(() => document.querySelector('[data-usage-section="sessions"] button').click());
    const range = await waitFor("the sessions page", () =>
      page.evaluate(() =>
        document.querySelector("[data-usage-session]")
          ? document.querySelector("[data-usage-session-range]").textContent
          : null,
      ),
    );
    if (synthetic) {
      const total = expected(7).sessions;
      const want = `1–${Math.min(10, total)} of ${total}`;
      check(range === want, `The sessions range is "${range}", not "${want}"`);
    }
    await page.evaluate(() => document.querySelector('[data-usage-section="breakdown"]').scrollIntoView());
    await sleep(300);
    await shot("06-usage-breakdown-sessions");
    const statuses = await page.evaluate(() =>
      [...document.querySelectorAll("[data-usage-source-status]")].map((item) => item.textContent),
    );
    return statuses.join(" | ");
  });

  await step("Plan limits show Claude Code's and Codex's windows", async () => {
    await page.evaluate(() => window.scrollTo(0, 0));
    const cards = await planLimits();
    await page.evaluate(() => document.querySelector('[data-usage-section="limits"]').scrollIntoView());
    await sleep(300);
    await shot("07-usage-plan-limits");
    if (!realLogins) {
      const claude = cards["claude-code"];
      check(claude.plan === "Max 20× plan", `Claude Code's plan is "${claude.plan}"`);
      check(
        claude.windows[0]?.startsWith("Session42% used") && claude.windows[1]?.startsWith("Weekly63% used"),
        `Claude Code's windows are ${JSON.stringify(claude.windows)}`,
      );
      check(cards.codex.plan === "Plus plan", `Codex's plan is "${cards.codex.plan}"`);
      check(
        cards.codex.windows[0]?.startsWith("Session18% used") && cards.codex.windows[1]?.startsWith("Weekly84% used"),
        `Codex's windows are ${JSON.stringify(cards.codex.windows)}`,
      );
      check(claude.source.startsWith("Live") && cards.codex.source.startsWith("Live"), "A reading is not marked Live");
    }
    return describePlanLimits(cards);
  });

  await step("Plan limits: a refresh within 30 seconds does not ask the providers again", async () => {
    if (realLogins) return "skipped with real logins";
    // The page asked when it opened, more than 30 seconds ago: this refresh asks again.
    await refreshAndSettle();
    await planLimits();
    planLimitsCheckedAt = Date.now();
    // From here on the providers reject Claude Code's token and OpenAI is down.
    writePlanLimitsFixture({ claudeStatus: 401, codexStatus: 503 });
    await refreshAndSettle();
    check(Date.now() - planLimitsCheckedAt < 30_000, "The second refresh came more than 30 seconds later");
    const cards = await planLimits();
    check(
      !cards["claude-code"].message && !cards.codex.message,
      `The providers were asked again within 30 seconds: ${describePlanLimits(cards)}`,
    );
    return describePlanLimits(cards);
  });

  await step("Plan limits: a rejected token and an outage keep the last reading and say why", async () => {
    if (realLogins) return "skipped with real logins";
    await sleep(Math.max(0, planLimitsCheckedAt + 31_000 - Date.now()));
    await refreshAndSettle();
    const cards = await planLimits((next) => next["claude-code"].message && next.codex.message);
    const claude = cards["claude-code"];
    check(
      claude.message === "Session expired — it refreshes the next time claude runs. Open Claude Code to refresh it.",
      `Claude Code says "${claude.message}"`,
    );
    check(claude.windows[0]?.startsWith("Session42% used"), "Claude Code's last reading is gone");
    check(
      cards.codex.message.startsWith("OpenAI is having trouble (503) — retrying in"),
      `Codex says "${cards.codex.message}"`,
    );
    check(cards.codex.windows[1]?.startsWith("Weekly84% used"), "Codex's last reading is gone");
    await page.evaluate(() => document.querySelector('[data-usage-section="limits"]').scrollIntoView());
    await sleep(300);
    await shot("08-usage-plan-limits-errors");
    writePlanLimitsFixture();
    return describePlanLimits(cards);
  });

  await step("Refresh picks up usage appended to a log", async () => {
    if (!synthetic) return "skipped with linked logs";
    const sessionId = "claude-appended";
    const path = join(sandbox.home, ".claude", "projects", projects.scratch.replaceAll("/", "-"), `${sessionId}.jsonl`);
    const tokens = { input: 1234, cacheRead: 0, cacheWrite: 0, output: 4321 };
    const at = Date.now() - 1000;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(
      path,
      `${JSON.stringify({
        type: "assistant",
        sessionId,
        cwd: projects.scratch,
        timestamp: iso(at),
        requestId: "req_appended",
        message: {
          id: "msg_appended",
          model: "claude-sonnet-4-5-20250929",
          usage: { input_tokens: tokens.input, output_tokens: tokens.output },
        },
      })}\n`,
    );
    fixture.responses.push({
      source: "claude-code",
      sessionId,
      cwd: projects.scratch,
      at,
      model: "claude-sonnet-4-5-20250929",
      ...tokens,
      reasoning: 0,
    });
    const want = expected(7);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.evaluate(() => document.querySelector('[aria-label="Refresh usage"]').click());
    const state = await settled(
      (next) => next.metrics.sessions?.hint === `${want.records.toLocaleString()} usage records`,
    );
    return compare(state, want, "cost");
  });
}

/** The Plan limits cards, once the section has finished checking and `done` holds. */
function planLimits(done = () => true) {
  return waitFor(
    "the plan limit windows",
    async () => {
      const cards = await page.evaluate(() => {
        const section = document.querySelector('[data-usage-section="limits"]');
        if (!section || section.textContent.includes("Checking…")) return null;
        const text = (node) => node?.textContent.trim().replace(/\s+/g, " ") ?? "";
        return Object.fromEntries(
          [...section.querySelectorAll("[data-plan-limits]")].map((card) => [
            card.dataset.planLimits,
            {
              plan: text(card.querySelector(".truncate")),
              windows: [...card.querySelectorAll("[data-plan-limit-window]")].map(text),
              message: text(card.querySelector("[data-plan-limits-message]")),
              source: text(card.querySelector("[data-plan-limits-source]")),
            },
          ]),
        );
      });
      return cards?.["claude-code"] && cards.codex && done(cards) ? cards : null;
    },
    { timeoutMs: 30_000 },
  );
}

function describePlanLimits(cards) {
  return Object.entries(cards)
    .map(
      ([id, card]) =>
        `${id}: ${card.plan}; ${card.windows.join(", ") || "no windows"}${card.message ? `; ${card.message}` : ""}`,
    )
    .join(" | ");
}

/** Presses the page's refresh button and waits for the report and plan limits to settle. */
async function refreshAndSettle() {
  await page.evaluate(() => window.scrollTo(0, 0));
  await settled(() => true);
  await page.evaluate(() => document.querySelector('[aria-label="Refresh usage"]').click());
  await sleep(500);
  await settled(() => true);
}

async function step(title, body) {
  try {
    record(title, "pass", String((await body()) ?? ""));
  } catch (error) {
    await shot(`fail-${results.length}`).catch(() => {});
    record(title, "fail", String(error.message ?? error));
  }
}

/** What the page shows, read from the DOM. */
function read() {
  return page.evaluate((root) => {
    const view = document.querySelector(root);
    if (!view) return null;
    const text = (selector, within = view) => within.querySelector(selector)?.textContent?.trim() ?? "";
    const daily = view.querySelector('[data-usage-section="daily"]');
    return {
      heading: text("h1"),
      scope: text("[data-usage-scope-label]"),
      loading: Boolean(view.querySelector('[aria-label="Refresh usage"]:disabled')),
      pressed: [...view.querySelectorAll('[aria-pressed="true"]')].map((button) => button.textContent.trim()),
      caption: daily ? text(".uppercase", daily).toUpperCase() : "",
      total: text("[data-usage-total]"),
      sources: Object.fromEntries(
        [...view.querySelectorAll("[data-usage-source]")].map((item) => [
          item.dataset.usageSource,
          item.querySelector(".tabular-nums").textContent.trim(),
        ]),
      ),
      metrics: Object.fromEntries(
        [...view.querySelectorAll("[data-usage-metric]")].map((card) => {
          const lines = [...card.querySelectorAll("p")].map((line) => line.textContent.trim());
          return [card.dataset.usageMetric, { value: lines[0], hint: lines[1] }];
        }),
      ),
      sections: [...view.querySelectorAll("[data-usage-section]")].map((section) => section.dataset.usageSection),
    };
  }, page$);
}

function settled(done) {
  return waitFor("the report", async () => {
    const state = await read();
    return state && !state.loading && done(state) ? state : null;
  });
}

async function press(label) {
  const pressed = await page.evaluate(
    (root, text) => {
      const button = [...document.querySelectorAll(`${root} button`)].find(
        (entry) => entry.textContent.trim() === text && !entry.disabled,
      );
      button?.click();
      return Boolean(button);
    },
    page$,
    label,
  );
  check(pressed, `There is no enabled "${label}" button`);
}

/** Compares what the page shows with the independent totals. */
function compare(state, want, measure) {
  if (!synthetic) {
    const { tokens, sessions } = state.metrics;
    return `${state.total}; ${tokens.value} tokens (${tokens.hint}); ${state.metrics["cache-reads"].value} cache reads; ${sessions.value} sessions; ${sessions.hint}`;
  }
  const same = (label, got, value) => check(got === value, `${label} is "${got}", expected "${value}"`);
  same("The headline", state.total, measure === "cost" ? money(want.cost) : compact(want.tokens));
  const format = measure === "cost" ? money : compact;
  if (want.claudeTokens)
    same("Claude Code", state.sources["claude-code"], format(measure === "cost" ? want.claudeCost : want.claudeTokens));
  if (want.codexTokens)
    same("Codex", state.sources.codex, format(measure === "cost" ? want.codexCost : want.codexTokens));
  same("Cost", state.metrics.cost.value, money(want.cost));
  same("Tokens", state.metrics.tokens.value, compact(want.tokens));
  same("In and out", state.metrics.tokens.hint, `${compact(want.input)} in · ${compact(want.output)} out`);
  same("Cache reads", state.metrics["cache-reads"].value, compact(want.cacheRead));
  same("Active sessions", state.metrics.sessions.value, want.sessions.toLocaleString());
  same("Usage records", state.metrics.sessions.hint, `${want.records.toLocaleString()} usage records`);
  return `${state.total}, ${state.metrics.tokens.value} tokens, ${want.sessions} sessions, ${want.records} records`;
}

/** A screenshot of the settings content only: the page, without the window chrome. */
async function shot(name) {
  const clip = await page.evaluate((root) => {
    const box = document.querySelector(root)?.closest("main")?.getBoundingClientRect();
    return box ? { x: box.x, y: box.y, width: box.width, height: Math.min(box.height, innerHeight) } : null;
  }, page$);
  if (!clip) return;
  writeFileSync(join(outDir, `${name}.png`), await page.screenshot(clip));
}

function parseArgs(argv) {
  const parsed = {};
  for (let index = 0; index < argv.length; index += 1) {
    const name = argv[index].replace(/^--/, "");
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) parsed[name] = true;
    else {
      parsed[name] = value;
      index += 1;
    }
  }
  return parsed;
}
