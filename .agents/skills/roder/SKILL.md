---
name: roder
description: Create a Roder (a long-lived Roder Desktop project coordinator) when the user asks for one or invokes $roder.
---

# Roder

A Roder is a long-lived coordinator for one project workspace in Roder
Desktop. It keeps one thread, versioned files (`INSTRUCTIONS.md`, the user's
`AGENTS.md`, `NOTES.md`, `WORKERS.md`, `DIGEST.md`) and the project's issue
board. It delegates repository work to worker threads, each in its own git
worktree, reads their reports, and asks the user on an issue when only they
can decide; the user's answer goes straight back to the thread that asked. It
never edits code or merges by itself.

Use this skill when the user asks for a Roder or a long-lived project
assistant, or invokes `$roder`. It ships with Roder Desktop and works in any
workspace.

## Create one

- Ask only for what is missing: a display name and a long-lived mission. Reuse
  details already given; don't send the user to the UI.
- Call `roder_create` with `name` and `mission`. It uses this thread's
  workspace by default. If the user names another workspace, pass
  `workspaceName` (or `workspaceId`, never both); `roder_workspaces` lists
  them. `projects_list` lists issue projects, not workspaces. If a name is
  ambiguous, ask the user to choose; never guess or create a workspace.
- Pass `modelProvider` and `model` together (and `reasoning`) only when the
  user asked for them. Omit unused optional fields.
- If this thread has no `roder_create` tool, it is older than the tool: ask the
  user to start a new chat. Don't invent a fallback.

## After creating it

- New Roders start paused. Creating one does not allow you to enable proactive
  work, schedule wakes, change budgets or start a run; only the user does that,
  in the app, and proactive work needs the desktop running.
- Report the returned Roder ID, workspace ID, thread ID and paused status, only
  after the tool returns. Keep any error the tool gives.
- A mission that spans several repositories doesn't set up access to them; say
  what still needs to be set up.

For other Roder Desktop settings, use `$roder-config` through `desktop_config`
(`skills/read` with `{"selector":{"name":{"name":"roder-config"}}}`). Change
only what was asked, verify it, never pass credentials, and get the user's
approval before enabling an executable MCP integration.
