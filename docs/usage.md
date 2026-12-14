# Usage

Settings > Usage reports token usage and an estimated API cost across projects and the agent
backends the app runs. Usage is read on this computer, the logs are opened read-only, and no
usage record is sent anywhere. The only network requests are the two plan-limit reads below.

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

Claude Code does not write its plan limits to disk, so the page asks each provider for them with
the login its CLI already has, the way the CLI does itself.

![Plan limits with mocked provider replies](assets/usage/07-usage-plan-limits.png)

| Provider    | Request                                                                                                      | Shows                                                           |
| ----------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| Claude Code | `GET https://api.anthropic.com/api/oauth/usage`, `Authorization: Bearer`, `anthropic-beta: oauth-2025-04-20` | The 5-hour session and weekly windows: percent used, reset time |
| Codex       | `GET https://chatgpt.com/backend-api/wham/usage`, `Authorization: Bearer`, `chatgpt-account-id`              | The primary and secondary windows and the live plan             |

**Logins.** Claude Code's login is read in Claude Code's own order. On macOS that is the Keychain
item `Claude Code-credentials` first (with `security find-generic-password`), suffixed with a
hash of the folder when `CLAUDE_CONFIG_DIR` is set. `<config>/.credentials.json` is used only
when the Keychain has nothing usable, because Claude Code leaves a stale copy of that file behind
after it moves a login into the Keychain. Codex's login is `tokens.access_token` in
`$CODEX_HOME/auth.json`. A token is read for each request and sent only to its own provider. It
is never copied, saved, logged or refreshed: the CLI owns it and refreshes it when it runs.
Redirects are refused.

**Cache and backoff.** Readings are kept in `usage-cache/plan-limits.json` (windows, plan and
times; never a token) and shown at once when the page opens. The page then asks again, but a
provider is asked at most once every 30 seconds, and not while it is backing off:

| Failure                                 | Waits                                                        | The page says                                                                                                   |
| --------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| 401 or 403                              | 10 minutes, or until the CLI's token changes                 | Session expired — it refreshes the next time `claude` (or `codex`) runs. Open the CLI to refresh it.            |
| Keychain denied                         | 10 minutes                                                   | A Claude Code login exists, but macOS Keychain denied access to it — approve the prompt (choose “Always Allow”) |
| 429                                     | Retry-After, 30 seconds to 1 hour (5 minutes without one)    | Rate limited by Anthropic (or OpenAI)                                                                           |
| 5xx                                     | Retry-After, 30 seconds to 30 minutes (1 minute without one) | Anthropic is having trouble (503)                                                                               |
| Other status, or a body without windows | 15 minutes                                                   | Usage check failed (404), or Usage format changed                                                               |
| Network or 8-second timeout             | 30 seconds                                                   | Couldn't reach Anthropic, or Anthropic didn't respond                                                           |
| No login, or a Codex API key            | 10 minutes, or until a login appears                         | Sign in to Claude Code, or API keys have no plan usage                                                          |

The last good reading stays on screen through later failures, with the message under it. For
Codex, the newest rate-limit reading in its session logs is shown instead when it is newer than
the last live one, or when there is no live one.

`RODER_DESKTOP_PLAN_LIMITS_FIXTURE` names a JSON file (`{ "claude": <body>, "codex": <body>,
"claudePlan": "Max 20×", "claudeStatus": 401, "codexStatus": 503 }`) whose bodies, or statuses
when set, stand in for both providers. No login is read and nothing is sent. The file is read for
each request, so a run can change the replies while the app is open. The end-to-end run uses it.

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
Plan limits come from the fixture above. The run checks the windows and plans, then that a
refresh within 30 seconds does not ask again, then (with the fixture switched to a 401 and a 503)
that each card keeps its last reading and shows the expired-session and outage messages. `--real-logins` links the real Keychain folder and
`~/.codex/auth.json` into the sandbox instead (links, never copies), so the page asks the
providers for the real windows; keep those screenshots outside the repository too.
