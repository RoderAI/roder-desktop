# Roder Desktop

A desktop workbench for coding agents. Open a project, start an agent, and keep the conversation, terminal, browser, files, and code review in one window, scoped to that project.

![Roder Desktop: a new agent in a project](https://dl.roder.sh/desktop/product/desktop-new-agent.png)

> Alpha software. Expect rough edges, and expect things to change between releases.

## Why it exists

Agent work spreads out. The plan lives in a chat window, the code in an editor, the test output in a terminal, and the documentation in a browser tab. Context gets lost between them, and a long run is hard to pick back up.

Roder Desktop keeps those surfaces together. Each thread belongs to a project folder, threads are saved on your machine so you can reopen them, and the panels open beside the conversation instead of in another app.

Roder runs on top of the [Roder agent harness](https://github.com/RoderAI/roder). Your threads, settings, and project state stay on your machine. Model requests go to the providers you connect.

## Features

**Threads in projects.** Pick a project folder, start an agent, and come back to recent threads from the start screen. Each thread keeps its transcript, model, and usage on disk.

Hover over a sidebar project and click Archive to hide it without deleting its conversations or stopping agents. Use the archive icon beside Projects to view archived projects and restore them. Archive choices are saved on this device.

**Subagents.** Spawn parallel subagents from one thread. The Subagents panel shows what is running and what has finished, and the transcript marks each subagent's lifecycle inline.

**Roders.** A Roder is a long-lived coordinator for a project. It keeps one thread, a few versioned files (its instructions, your rules, its notes, rules for its workers and a digest) and the project's issue board. It hands repository work to worker threads, each in its own git worktree and branch, reads their reports, and asks you on the issue when only you can decide. Your answer goes straight back to the thread that asked. A Roder never edits code or merges by itself, and a new one is paused until you enable it. See [`docs/roders.md`](docs/roders.md).

![The Subagents panel next to a thread](https://dl.roder.sh/desktop/product/desktop-subagents-panel.png)

**Models and providers.** Choose from the catalog the local harness reports, set reasoning effort, and pick which models show up in the composer. Connect a provider by signing in (ChatGPT, SuperGrok, or Claude Code through its local CLI) or by pasting an API key.

![The model picker in the composer](https://dl.roder.sh/desktop/product/desktop-model-picker.png)

**Setup that finds what you already have.** First-run setup notices API keys already set in your environment, such as `OPENROUTER_API_KEY`, and the Claude Code CLI on your machine. It marks them as connected and tells you what it found. Keys are never copied into Roder's settings.

**A composer for real work.** Type `$` to complete skills and `@` to target MCP servers. Plan mode and agent swarm mode sit next to the model picker, and voice input, sketches, and file attachments work on any turn.

**Local Git worktrees.** In a new thread, use **Checkout** beside **Local machine** to select an existing checkout or open **Manage worktrees** to create a new branch and checkout. The choice applies to the new thread; it doesn't move existing threads or switch the primary checkout's branch. To remove a Roder-created worktree, archive its threads, clear its local files and changes (including ignored files), and merge its commits into the primary checkout. Removal keeps the branch and archived conversations.

**Panels beside the chat.** Terminal, Browser, Canvas, Design, Review (changed files), Files, Extensions, and Subagents. They are scoped to the project you opened, so the agent and the evidence stay in one place.

**Settings you can live with.** Appearance includes several built-in themes, including Roder, Plain, and Black. You can also manage providers, models, skills, MCP servers, Git, and usage.

**Plugins.** A plugins marketplace, and an Extensions panel. Support for user-written extensions is in progress.

## Install

**macOS (Apple silicon):** download `Roder-macos-arm64.dmg`, open it, and drag Roder into Applications. Builds are signed and notarized, and updates arrive inside the app.

**Windows (x64):** download `Roder-windows-x64-installer.exe` and run it.

Installers are on [roder.sh/desktop](https://roder.sh/desktop/) and on the [GitHub releases page](https://github.com/RoderAI/roder-desktop/releases). For other platforms, build from source (see [Develop](#develop)).

## First run

1. **Connect a provider.** Sign in with a ChatGPT, SuperGrok, or Claude Code setup you already have, or paste an API key. Each API-key provider links to its key page.
2. **Pick a default model.** New agents start on this model. You can change it at any time.
3. **Add a project.** Choose the folder agents should work in.
4. **Send your first message.** Start the agent and watch it work in the transcript.

## Configure Roder and create Roders from chat

Ask Roder to configure itself, or invoke `$roder-config`. Desktop provides the
`desktop_config` tool for live runtime settings, provider/model defaults, skill
configuration, and MCP/workflow discovery and approval. The tool uses an
allowlisted app-server bridge, not browser scripting or unrestricted RPC access.
Credential changes and arbitrary Electron preferences are not exposed through
this tool. Executable MCP integrations require explicit approval; restart-only
settings are reported as such.

To create a Roder from chat, ask, for example, "Create a Roder named Release
Watcher to monitor this project's releases," or invoke `$roder`. The model asks
only for a missing name or mission and calls `roder_create` for the current
workspace, or one you name (`roder_workspaces` lists them). You can also create
one from the Roders page. The `$roder` skill is built into Desktop, so it works
in any workspace.

New Roders are **paused**: creating one does not enable proactive work or start
a run, and proactive work needs the Desktop app running. A thread's tools are
fixed when it is created, so after updating Desktop start a new chat (or a
Roder's **Fresh conversation**) to get newly added tools.

## How it fits together

Roder Desktop is an Electron shell around the Roder agent harness. The shell renders the workspace, and it starts the harness as a local process and talks to it over JSON-RPC on stdio. The harness version is pinned in `roder-distro-config.toml` and bundled into the app.

```
Roder Desktop (Electron + React)
        │  JSON-RPC over stdio
        ▼
roder app-server (agent harness)
        │
        ├── threads, transcripts, and usage on disk (~/.roder)
        ├── model providers you connect
        └── tools that run inside the project folder
```

Protocol reference: [`docs/api.md`](docs/api.md). UI conventions: [`docs/design.md`](docs/design.md).

### Pi backend

Install the Pi CLI, open `pi`, and use `/login` or configure a provider in Pi.
In Desktop, choose **Pi** in the composer backend picker or under **Settings
→ Providers**. Desktop uses Pi's own models and credentials; Pi runs with
your local account's permissions and applies its own workspace-trust rules.

Pi chats support streaming, model and thinking selection, saved history,
and native extension dialogs. The branch icon next to the composer opens
Pi's session tree. During a provider retry, **Cancel retry** stops the
retry without clearing Pi's queued input.

## Develop

You need Node 24 or 25 (the packaging step checks for these), pnpm 12, and Rust 1.100.0 for the embedded harness build.

```sh
pnpm install
pnpm dev
```

`pnpm dev` builds the pinned `roder` debug binary into `resources/bin/`, then starts Electron Forge with Vite.

On macOS, `pnpm build:dev` builds a standalone **Roder Dev.app** with a black icon and a separate Electron profile.
Open it from `out/Roder Dev-darwin-<arch>/`. It does not take over the release app's update channel or OAuth callback
scheme. The embedded harness still uses your normal Roder state unless you set `RODER_CONFIG_DIR` before launching.

| Command                | What it does                                             |
| ---------------------- | -------------------------------------------------------- |
| `pnpm dev`             | Build the debug harness and launch the app               |
| `pnpm build:dev`       | Build a standalone macOS dev app                         |
| `pnpm storybook`       | Open the desktop UI catalog in your browser              |
| `pnpm build-storybook` | Build the catalog as a static site                       |
| `pnpm typecheck`       | TypeScript plus workspace package checks                 |
| `pnpm test`            | Vitest                                                   |
| `pnpm e2e:roders`      | Roders flow in the real app, isolated (needs a sign-in)  |
| `pnpm lint`            | oxlint                                                   |
| `pnpm format`          | oxfmt                                                    |
| `pnpm make`            | Typecheck, then build distributables with Electron Forge |

Forge packages the app as **Roder** (`sc.roder.desktop`), unpacks `node-pty` from asar, and ships `resources/bin` as an extra resource. Local `pnpm make` can also produce Linux deb and rpm packages, but the release CI currently publishes macOS (Apple silicon) and Windows (x64) only.

### Desktop UI catalog

Run `pnpm storybook` to open the component catalog at `http://127.0.0.1:6006`.
The preview uses the desktop's fonts, styles, and components without starting Electron
or the embedded harness. Use the paintbrush toolbar to switch between light and dark.
Stories and local fixtures live in `src/stories/`. `pnpm build-storybook` builds a
static copy into `storybook-static/`.

### Roders end-to-end run

`pnpm e2e:roders` drives the Roders flow in the real app with the real engine and a real model: add a
project with the picker, create a Roder, ask for a change, and check the issue, the worker's worktree, the
answer box and the Roder page. It runs against a throwaway home, profile and scratch git repository, and
is not part of `pnpm test`. See [`docs/roders-e2e.md`](docs/roders-e2e.md).

### The embedded harness

Desktop embeds the published `roder/v0.4.35` release tag. The bundled harness includes the interactive Claude Code and Pi backends, along with the extensions used by Desktop.

To use Claude Code, install the `claude` CLI and run `claude auth login` in a terminal. Choose **Claude Code** from the composer’s agent backend picker or in **Settings → Providers**. Claude Code runs locally in the selected workspace with Desktop’s Full access policy. In an idle Claude conversation, `/workflows` opens Dynamic Workflows, and `/tasks`, `/agents`, and `/subagents` open Claude’s Background view.

To exercise the bundled sidecar with an authenticated CLI, run `RODER_DESKTOP_LIVE_CLAUDE=1 pnpm exec vitest run test/claude-code-live.test.ts`. The test uses bypass permissions in a temporary workspace.

| Goal                                              | Command                              |
| ------------------------------------------------- | ------------------------------------ |
| Compare the pin with the latest crates.io release | `pnpm roder:distro:check`            |
| Change the pinned version                         | `pnpm roder:distro:update <version>` |
| Build a release binary into `resources/bin`       | `pnpm roder:distro:release`          |

Details live in [`.agents/skills/roder-distro/SKILL.md`](.agents/skills/roder-distro/SKILL.md). Upstream harness: [RoderAI/roder](https://github.com/RoderAI/roder).

## Releasing

Push a tag that matches `v*` or `desktop/v*`. GitHub Actions builds a signed and notarized macOS DMG and zip, plus a Windows installer, and attaches them to the GitHub release. When R2 credentials are present, the same files also publish to the download mirror. Release workflows can also be run manually for a dry run.

## Links

- Product page: [roder.sh/desktop](https://roder.sh/desktop/)
- Releases: [github.com/RoderAI/roder-desktop/releases](https://github.com/RoderAI/roder-desktop/releases)
- Agent harness: [github.com/RoderAI/roder](https://github.com/RoderAI/roder)
- App-server protocol: [`docs/api.md`](docs/api.md)
