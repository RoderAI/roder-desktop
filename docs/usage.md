# Usage

Settings > Usage reports token usage and an estimated API cost across projects and the agent
backends the app runs. Everything is read on this computer. Nothing is sent anywhere, and the
logs are opened read-only.

![The Usage page with synthetic data](assets/usage/01-usage-7d-cost.png)

## Sources

| Source      | Read from                                                                                                | One record is                          |
| ----------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Roder       | The engine's local analytics, through `stats/tokens` and `stats/sessions`                                | One model's use by one thread on a day |
| Claude Code | `<config>/projects/**/*.jsonl`, where `<config>` is `CLAUDE_CONFIG_DIR`, `~/.config/claude`, `~/.claude` | One assistant response                 |
| Codex       | `<home>/sessions/**/*.jsonl`, where `<home>` is `CODEX_HOME` or `~/.codex`                               | One `token_count` event                |

Claude Code writes a response once per content block with a growing output count, and a resumed
session copies earlier responses into a new file. A response is identified by its message and
request ids, and the line with the largest count is kept, so it is counted once.

Codex reports the last request's usage and a running total. Cached input is taken out of input,
and reasoning out of output, so no token is counted twice. An event whose running total did not
move (Codex repeats one when only the rate limits change) is not counted again.

The engine groups by one dimension at a time, so Roder's usage is asked for per local day, by
model and then by thread. It carries the day's date, not a time. The engine reports prompt,
completion and cached-prompt tokens only; cache writes and reasoning are not separated. A
workspace recorded as a hash or a bare name cannot be matched to a project.

## Periods, projects and deltas

7D, 30D and 90D are the last 7, 30 or 90 local days including today. Each total is compared with
the equally long span that ends where the period starts. A change is shown only when the earlier
span has a value.

**Current** limits the report to the active project: its folders, their git worktrees, and
sessions started in a folder above or below one of them.

## Cost

A cost a log records itself is used as it is. Otherwise each record is priced from the bundled
OpenRouter snapshot (`src/data/openrouter-pricing.json`, see [cost estimates](cost-estimates.md)):
uncached input, cache reads, cache writes and output (with reasoning) at their own rates. A logged
model name is matched to its catalog id, then to the closest listed name that contains it or that
it contains. A model with no rate stays unpriced: it shows `N/A`, and a total that leaves some
usage out is marked "Some models are unpriced".

This is an estimate, not a bill. Subscriptions, tiered rates above a context size and fast-mode
surcharges are not modelled, and today's snapshot is applied to past usage.

## Plan limits

Codex writes its rate-limit windows into its session logs; the newest reading is shown. Claude
Code does not write its limits to disk, and the page does not ask a provider for them.

## Speed and storage

Parsed usage is kept in `usage-cache/` in the app's profile, one file per log. A refresh reads
only the bytes appended since the last one, and skips logs last written more than 181 days ago
(two 90-day spans and a day). Lines are filtered as bytes before they are parsed, so large tool
output is never decoded. A scan is reused for a minute; the refresh button scans again. Usage
stays reportable after a CLI prunes its own logs, until it is older than 181 days.

## Checking it end to end

```sh
pnpm bundle:roder   # once
pnpm e2e:usage
```

`scripts/e2e-usage.mjs` starts the dev app on a throwaway home and profile (as
[the Roders run](roders-e2e.md) does), writes 100 days of synthetic Claude Code and Codex logs,
and compares the page with totals the script works out itself for 7D, 30D, 90D, Tokens, Cost,
the chart's hover breakdown, the current project, sessions, and a refresh after a log grows. No
model is called. The report and screenshots go to `.qa/usage-e2e/`.

`--claude-projects <dir>` and `--codex-sessions <dir>` link real log folders into the sandbox
instead. Those screenshots show real spend: pass `--out` a folder outside the repository.
