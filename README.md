# AgentTerm

A terminal-first desktop workspace for running any CLI coding agent, with plans, specs, diffs and artifacts visible without leaving the app.

> **Status: early build.** Eleven of the 12 M1 features and all of M2 are done, and M3 has begun. See [Current state](#current-state).

## Why

AgentTerm is built around three problems with running several coding agents at once:

1. **Too many terminal windows**, and no way to tell which agent is waiting on you.
2. **Specs you can't read where they're written.** Copilot CLI produces a markdown plan, and you have to leave the terminal to read it in VS Code.
3. **Noise.** VS Code's Copilot UI shows files you aren't working on, and running several agents there is painful.

## Current state

| Area | State | Still missing |
|---|---|---|
| Session sidebar (A1) | Done | |
| Clickable paths (B2) | Done | |
| Markdown preview (B3) | Done | |
| Command palette and hotkeys (A9) | Done | |
| Resume conversations (A6) | Done | |
| Split panes and grid (A4) | Done | |
| Launch presets (A8) | Done | |
| Auto-named sessions (A10) | Done | |
| "Needs you" detection (A2) | Done | |
| Agents' plan folders (B1) | Done | |
| Per-session changes (C1) | Works in worktree, shared-folder and non-git modes | Telling apart two sessions that write to one shared folder at the same moment, unless the agent has hooks and wrote with its own edit tool |
| Hook setup (E2, M4) | Installs, removes and sets status and file ownership | Turn boundaries for C5 |
| Windows shells (G1) | Done | |
| Sessions that survive restarts (A5, M2) | Done, as a setting. By default agents end with the app | |
| Workspaces per project (A7, M2) | Done | |
| Session groups (A12, M3) | Done | |
| Usage meter (E4, M2) | Done for Claude Code and Copilot CLI | |
| Edit markdown in place (B7, M2) | Done | |
| Comments on specs and diffs (B5, D4, M2) | Done | |
| Pull requests and their checks (D3, M3) | Done for GitHub, through its `gh` CLI | |

## Getting started

**Platform:** Windows first.

You need Node.js and Git. In the `poc` folder:

```
npm install
npm start
```

To create pull requests, install the [GitHub CLI](https://cli.github.com) and run `gh auth login`.

You also need at least one CLI coding agent installed. The planned adapters cover Copilot CLI, Claude Code, Codex, Gemini and OpenCode.

## Roadmap

There are 47 features: 22 musts, 19 shoulds and 6 parked.

### M1: Daily driver

Replace separate terminal windows with one app, and read Copilot plans without opening VS Code.

- **Sessions:** live status sidebar (A1), "Needs you" detection (A2), resume conversations (A6), auto-naming (A10)
- **Workspace:** split panes and grid (A4), launch presets (A8), command palette and hotkeys (A9)
- **Specs:** plans from agents' hidden folders (B1), clickable paths (B2), full-quality markdown preview (B3)
- **Changes:** only this session's changes (C1)
- **Platform:** Windows-first shell support (G1)

### M2: Spec loop and persistence

Edit and annotate plans and diffs, send feedback to the agent, and keep sessions alive across restarts.

- Sessions that survive restarts (A5)
- Workspaces per project (A7)
- Annotate a spec and send feedback (B5)
- Edit markdown in place (B7)
- Comment on a diff and send to the agent (D4)
- Usage and cost meter (E4)

### M3: Ship and distribute

Turn agent work into pull requests, run agents remotely, and install the app on other machines.

- Create a pull request and watch CI (D3)
- Session groups (A12)
- Run agents over SSH or in WSL (G2)
- Auto-update and installer (G6)

### M4: Should-haves

Listed in planned order:

1. Attention inbox (A3)
2. Noise filters (C3)
3. Focus mode (C2)
4. Pinned Plan tab (B4)
5. One-click hook setup (E2)
6. Merge and clean up a worktree (D2)
7. Accept or reject per file and hunk (D1)
8. Per-turn timeline and checkpoints (C5)
9. Plan version history (B6)
10. Quick look over the terminal (B9)
11. Broadcast a prompt (A11)
12. Overlap warnings (C6)
13. ACP rich mode (E1)
14. Prompt library and file drop (F3)
15. Built-in browser preview (F4)
16. Search across sessions (F5)
17. Phone approvals (G3)
18. VS Code themes and keybindings (G4)
19. Open in VS Code (G5)

### Parked until after launch

Show subagents under their session (A13), task progress from checklists (B8), mark files as reviewed (C4), fan out and compare agents (D5), CLI that agents can use (E3), agents can spawn sessions (E5), start from an issue (F1), Kanban board (F2).

## Architecture

- **Separate PTY host process.** PTYs run outside the UI and talk to it over a local socket. Surviving restarts (A5) and SSH/WSL sessions (G2) both depend on this. The host is in place.
- **One adapter per agent.** Each adapter knows its CLI's resume command, plan folder, transcript format, hook setup and usage data. Agent-specific code stays there.
- **One feedback path.** Comments on specs (B5) and diffs (D4) share a comment model and a single "send to agent" route.
- **Plain terminal first.** PTY mode is always the default and the fallback. ACP (E1) and hooks (E2) only add precision.

**Built with:** Electron, node-pty (ConPTY), xterm.js, Monaco, marked, DOMPurify and Mermaid.

The app is in `poc/`. See [its README](poc/README.md) for the layout.

## Working with the feature map

[`feature_map.json`](feature_map.json) is the source of truth for scope, priorities, dependencies and acceptance criteria. If this README disagrees with it, the feature map wins.

When picking up work, whether you are a person or an agent:

1. Choose a feature from the earliest unfinished milestone whose `depends_on` features are ready.
2. Set its `status` to `in_progress`.
3. Build against its `acceptance` list.
4. Set `passes` to `true` only after verifying every criterion, then set `status` to `done`.
5. Update the `updated` date, and this README if the current state or roadmap changed.

| Field | Values |
|---|---|
| `priority` | `must`, `should`, `later` |
| `effort` | `S` (days), `M` (1-2 weeks), `L` (3+ weeks) |
| `status` | `todo`, `partial`, `in_progress`, `done` |

## Known risks

- **Undocumented formats.** Usage data comes from the agents' local transcripts, which may change without notice.
- **Code signing.** Without a certificate, Windows SmartScreen warns on install.

## License

TODO