# Roders end-to-end run

`scripts/e2e-roders.mjs` runs the Roders flow in the real desktop app, with the real engine and a
real model, and checks the result in the app's own state. It is a manual check, not part of
`pnpm test` or CI: it needs a signed-in model provider and spends real tokens. It runs on macOS.

```sh
pnpm install
pnpm bundle:roder     # once, builds resources/bin/roder
pnpm e2e:roders
```

A run takes two to ten minutes per model. It opens an app window; leave it alone while it runs. The exit
code is 0 when no step failed. The report and screenshots go to `.qa/roders-e2e/` (ignored by git):
`report.md`, `report.json`, `app.log` (`app-after-restart.log` after step 9b) and one PNG per
screenshot.

| Option                          | Meaning                                                                                              |
| ------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `--out <dir>`                   | Where the report and screenshots go. Default `.qa/roders-e2e`.                                       |
| `--models <provider>:<model>,…` | The models to run, one whole flow each. Default `codex:gpt-6.2-astra,claude-code:claude-sonnet-5-5`. |
| `--auth-dir <dir>`              | The engine sign-in store to link. Default `~/.roder/auth`.                                           |
| `--no-keychain-link`            | Do not link the login keychain for a `claude-code` model (see Model credentials).                    |
| `--turn-minutes <n>`            | How long to wait for one model turn. Default 8.                                                      |
| `--stop-after <step>`           | Stop after this step number; later steps are reported as skipped.                                    |
| `--keep-open`                   | Leave the app running at the end, until Ctrl-C, to look around.                                      |
| `--keep-temp`                   | Keep the sandbox directory instead of deleting it.                                                   |

By default the flow runs twice, once on a GPT model through the engine's Codex sign-in and once on
an Anthropic model through Claude Code. Each model gets its own sandbox and its own app launch, one
after the other. `report.md` in the output folder has one column per model; each model's own
report, screenshots and `app.log` are in a folder named after it. With one model, everything is
written straight into the output folder. The Roder uses the reasoning effort the dialog selects for
the model, and its workers use the Roder's model.

## What it checks

| Step | What                                                                                                                                                               |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | Adds the scratch project through the custom picker (search, select, ⌘Enter).                                                                                       |
| 2    | Creates the project's Roder in the dialog, then saves `INSTRUCTIONS.md` version 2 from the Files tab.                                                              |
| 3    | Sends the Roder a request from its thread's composer: add a one-line `CONTRIBUTING.md`.                                                                            |
| 4    | The issue store has an issue with `doneCriteria`, created by the Roder through `roder_command`.                                                                    |
| 5    | A worker thread runs in a new worktree on `roder/issue-<n>-<hex>`, forked from origin's default branch; the primary checkout is unchanged.                         |
| 6    | The worker's last message ends in a `Status: done` report, and `CONTRIBUTING.md` is in its worktree.                                                               |
| 7    | The report lands on the issue once, as an event the paused Roder holds; resuming it wakes it with an Activity update listing the event.                            |
| 8    | The Roder calls `askUser`; the answer typed into the Roder page's **Answer and hand back** box reaches the worker's thread once, and its delivery ends `answered`. |
| 9    | **Fresh conversation** moves the Roder to a new thread; file versions, issues and workers are the same before and after.                                           |
| 9b   | Restarts the app on the same sandbox: worker and earlier Roder thread keep the app's titles, under the scratch project, no `worktree-…`.                           |
| 10   | The Overview, Issues, Threads and Files tabs show that state. Screenshots are cropped to the Roders page.                                                          |

Model output varies, so every assertion reads state: `issues/issues.json` and `roders/` in the
sandbox profile, the engine's thread records, and git. No assertion reads the model's wording,
except the worker's `Status: done` line, which the worker brief fixes. The step's detail says where that
line sits: the Claude Code provider stores a whole turn as one message, so the report follows the
worker's earlier narration without a line break.

Step 7 looks for the `roder_events` tool on the Roder's thread and reports pending without it. A new
Roder is paused and a paused Roder keeps its events, so the step resumes the Roder to see the wake,
waits for that turn to end and pauses it again, so the later steps start from the same state.

Step 8 first gives the issue back to the worker, as the user, if the Roder took it while handling step 7,
so the question is tied to the worker. It checks that the answer hands the issue back to that thread,
that the comment's `delivery` names it, that the worker's thread has the answer as exactly one user
message, and that the delivery and the Roder's `answers` entry end `answered` once the worker's turn
finishes. If the Roder released or stopped the worker before the question, the step instead checks
that the answer is `held` and the issue went to the Roder, and says so in its detail.

## Isolation

The run never reads or writes your real app data. Everything lives under one temp directory:

```text
/tmp/roders-e2e-XXXXXX/
  home/                              HOME for the app and everything it starts
  home/.roder/                       the engine's state (threads, workspaces, config)
  home/.roder/auth -> ~/.roder/auth  the engine's sign-in store, linked
  home/Library/Keychains -> ...      claude-code models only, see Model credentials
  home/projects/roders-e2e-scratch/  the project, a new git repository
  origin.git/                        its bare origin
  userData/                          the Chromium profile: Roders, issues, settings
```

- **Profile.** `RODER_DESKTOP_USER_DATA_DIR` points the app at `userData/`. Only dev apps honour
  it, and only as an absolute path (`electron/main/user-data-dir.ts`). Without it a dev app uses
  `~/Library/Application Support/Roder Dev`.
- **Engine state.** `HOME`, `RODER_DATA_DIR` and `RODER_CONFIG_DIR` point at the sandbox, so the
  engine's threads and workspaces, the project picker's root, git configuration and CLI sign-ins
  (`gh`, Codex, Claude Code) all resolve inside it. A worker cannot push to a real remote or open
  a real pull request. Character generation finds no Codex sign-in and spends nothing.
- **Keychain.** The app starts with `--use-mock-keychain`, so Chromium's safe storage does not
  touch the real keychain item.
- **Ports.** The debugging port is a free port chosen for the run, passed as
  `RODER_DESKTOP_CDP_PORT`, so a running Roder or Roder Dev is not disturbed.
- **Evidence.** Before and after the run the script fingerprints the three real profile
  directories (`Roder`, `Roder Dev`, `Roder Dev Build`) from file metadata only: relative path,
  size and modification time, hashed. It also lists the open files of the run's own processes and
  fails if one is under those directories. A profile whose own app is running changes by itself;
  the report says which apps were running.

### Model credentials

The engine keeps provider sign-ins in `auth/` under its data directory and has no setting to read
them from somewhere else. The sandbox's `home/.roder/auth` is a symbolic link to your real
`~/.roder/auth`, so the isolated engine uses the sign-in you already have. Nothing is copied.

The link is not read-only: when an access token expires, the engine refreshes it and writes the new
one back to that store, exactly as your normal app does. A copy would be worse, because a refresh
made from a copy can invalidate the token your real app holds. To keep the run away from your
sign-in entirely, sign a separate engine directory in and pass it:

```sh
RODER_DATA_DIR=/path/to/e2e-engine resources/bin/roder auth login codex
pnpm e2e:roders --auth-dir /path/to/e2e-engine/auth
```

A `claude-code` model is different. The engine runs the Claude Code CLI, which keeps its sign-in
in the macOS login keychain, and the keychain is found through `HOME`. With the sandbox home the
CLI reports "not logged in". For a `claude-code` model only, the sandbox's
`home/Library/Keychains` is a symbolic link to your real `~/Library/Keychains`, so the CLI finds the
sign-in it already has. This makes your login keychain the default keychain for the processes of
that run; like the engine's store, the CLI may write a refreshed token back to it. The app itself
still uses the mock keychain. Pass `--no-keychain-link` to leave the keychain out, and set
`ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`) in the environment
instead; the run passes its environment to the app.

## Driving the app

The script talks to the renderer over the Chrome DevTools Protocol (`scripts/lib/cdp.mjs`): it
clicks buttons, types with `Input.insertText`, presses keys with `Input.dispatchKeyEvent`, reads
state through `window.roderDesktop.request`, and takes cropped screenshots. It sends no operating
system keystrokes, so it works without Accessibility permission.
