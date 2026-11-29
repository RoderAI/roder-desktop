import { appendFile, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { CLAUDE_LINE_MARKERS, readClaudeLine } from "../electron/usage/claude-log";
import { CODEX_LINE_MARKERS, initialCodexState, readCodexLine } from "../electron/usage/codex-log";
import { readJsonlFrom } from "../electron/usage/jsonl-reader";
import type { UsageRecord } from "../electron/usage/records";

const fixtures = join(__dirname, "fixtures", "usage");
const claudeLog = join(fixtures, "claude", "projects", "-work-alpha", "claude-session-a.jsonl");
const codexLog = join(
  fixtures,
  "codex",
  "sessions",
  "2026",
  "11",
  "20",
  "rollout-2026-11-20T11-00-00-codex-session-1.jsonl",
);

async function lines(path: string): Promise<unknown[]> {
  return (await readFile(path, "utf8"))
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as unknown);
}

test("a Claude Code log yields one record per assistant response with its own token categories", async () => {
  const results = (await lines(claudeLog)).map((line) => readClaudeLine(line, claudeLog));
  const records = results.flatMap((result) => (result && "record" in result ? [result.record] : []));

  // The user line, the API error and the zero-usage synthetic message are not usage.
  expect(records.map((record) => record.model)).toEqual([
    "claude-sonnet-4-5-20250929",
    "claude-sonnet-4-5-20250929",
    "claude-opus-4-7",
  ]);
  expect(results.filter((result) => result && "skipped" in result)).toHaveLength(1);

  const [first, final, logged] = records as [UsageRecord, UsageRecord, UsageRecord];
  expect(final).toMatchObject({
    sourceId: "claude-code",
    sessionId: "claude-session-a",
    projectPath: "/work/alpha",
    at: Date.parse("2026-11-20T10:00:02.000Z"),
    inputTokens: 100,
    outputTokens: 50,
    cacheReadTokens: 1000,
    cacheWriteTokens: 200,
    reasoningTokens: 0,
    loggedCostUsd: null,
  });
  // The same response is logged per content block; both lines share one identity.
  expect(first.id).toBe(final.id);
  expect(logged.id).not.toBe(final.id);
  expect(logged.loggedCostUsd).toBe(0.5);
});

test("a Claude Code record without a message id is identified by file, time and counts", () => {
  const line = {
    timestamp: "2026-11-20T10:00:00.000Z",
    message: { model: "claude-sonnet-4-5", usage: { input_tokens: 5, output_tokens: 1 } },
  };
  const read = (path: string) => (readClaudeLine(line, path) as { record: UsageRecord }).record;
  expect(read("/logs/one.jsonl").id).toBe(read("/logs/one.jsonl").id);
  expect(read("/logs/one.jsonl").id).not.toBe(read("/logs/two.jsonl").id);
  expect(read("/logs/one.jsonl").sessionId).toBe("one");
});

test("a Codex rollout splits cached input and reasoning, and counts a repeated event once", async () => {
  const state = initialCodexState("fallback");
  const records = (await lines(codexLog)).flatMap((line) => {
    const result = readCodexLine(line, state);
    return result && "record" in result ? [result.record] : [];
  });

  expect(
    records.map((record) => [
      record.inputTokens,
      record.cacheReadTokens,
      record.outputTokens,
      record.reasoningTokens,
      record.cacheWriteTokens,
    ]),
  ).toEqual([
    [600, 400, 200, 100, 0],
    [900, 600, 150, 50, 0],
    // No per-request usage on this event: the difference of the running totals.
    [500, 0, 100, 0, 0],
  ]);
  expect(records[0]).toMatchObject({
    sourceId: "codex",
    model: "gpt-5.1-codex",
    sessionId: "codex-session-1",
    projectPath: "/work/alpha",
    at: Date.parse("2026-11-20T11:00:00.000Z"),
  });
  expect(state.previous?.total).toBe(3600);
});

test("the JSONL reader resumes at the last complete line and leaves a half-written line for later", async () => {
  const path = join(await mkdtemp(join(tmpdir(), "roder-usage-reader-")), "log.jsonl");
  await writeFile(path, '{"usage":1}\n{"other":2}\n{"usage":3');
  const seen: unknown[] = [];
  const first = await readJsonlFrom(path, 0, ['"usage":'], (value) => seen.push(value));
  expect(seen).toEqual([{ usage: 1 }]);
  expect(first).toBe('{"usage":1}\n{"other":2}\n'.length);

  await appendFile(path, '3}\n{"usage":4}');
  const second = await readJsonlFrom(path, first, ['"usage":'], (value) => seen.push(value));
  // The last line has no newline yet but is complete JSON, so it counts.
  expect(seen).toEqual([{ usage: 1 }, { usage: 33 }, { usage: 4 }]);
  expect(second).toBe((await readFile(path)).length);
});

test("the JSONL reader handles lines longer than one read", async () => {
  const path = join(await mkdtemp(join(tmpdir(), "roder-usage-reader-")), "log.jsonl");
  const padding = "x".repeat(3 * 1024 * 1024);
  await writeFile(path, `{"pad":"${padding}"}\n{"usage":1,"pad":"${padding}"}\n{"usage":2}\n`);
  const seen: number[] = [];
  await readJsonlFrom(path, 0, ['"usage":'], (value) => seen.push((value as { usage: number }).usage));
  expect(seen).toEqual([1, 2]);
});

test("the markers match the lines each parser needs", async () => {
  const matches = async (path: string, markers: string[]) =>
    (await readFile(path, "utf8")).split("\n").filter((line) => markers.some((marker) => line.includes(marker))).length;
  // Every assistant line; the user line only quotes the word inside a string.
  expect(await matches(claudeLog, CLAUDE_LINE_MARKERS)).toBe(6);
  expect(await matches(codexLog, CODEX_LINE_MARKERS)).toBe(7);
});
