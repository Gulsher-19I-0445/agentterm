# AgentTerm

A Windows-first Electron app that runs CLI coding agents in real terminals and shows their plans, documents and diffs beside them. Proof of concept. Scope and status are in `feature_map.json`.

This record explains structure. Decisions are made in `specs/decisions.md`, which stays the source. The files in `decisions/` point to the ones a change could break.

## Processes

| Process | Code | Job |
|---|---|---|
| Renderer | `poc/renderer/` | The UI. Sandboxed, and reaches the rest only through `window.api` |
| Main | `poc/main.js`, `poc/lib/` | Sessions, status, changes, agents' files, git, pull requests |
| PTY host | `poc/host/host.js` | Owns every PTY. Detached, and reached over a named pipe with a token |

## Main flows

**Start a session.** Dialog or preset -> `session:create` -> `Sessions.create()`: find the repo, make a worktree if isolated, write the change baseline, connect to the PTY host or start it, open the hook server, then spawn the shell with the agent's command. The session is stored in `sessions.json`. A failure undoes each step.

**Output and status.** PTY -> host -> `PtyHost` client -> `Session.output()`, which feeds `StatusTracker` and sends `pty:data` to xterm.js. The tracker keeps its own headless terminal and looks for prompts on the rendered screen. Hook events outrank what it works out, until something shows they are out of date.

**Changes.** A recursive file watcher (polling inside WSL) tells `Ownership` who seemed active, then schedules a refresh. In git, the tracker writes the working tree as a tree with a private index and compares it with the one from the start. Elsewhere it compares with a snapshot of up to 5000 files.

**Agents' own files.** `Plans` polls each adapter's `records()` every second, links each conversation to a session, and passes on its plans, conversation id and usage. Resuming depends on that conversation id.

**Feedback.** A comment on a document or a diff line joins `s.comments`. `comments.send()` pastes the unsent ones into the terminal as one message.

**Quit.** `window-all-closed` -> `closeAll()` by default, or `detachAll()` with `keepAgentsRunning`. If the app crashes, the host sees its last client go and applies the same choice. At the next start, `reattach()` lists what still runs before the window opens.

## Dependencies

```
renderer -> preload (window.api) -> main -> lib/sessions -> the rest of lib
                                      main -> host/client -> (socket) -> host/host
```

- `lib/` imports neither Electron nor `host/`. `main.js` passes the host in.
- `host/host.js` imports only the protocol, node-pty and xterm. It must stay ignorant of agents and git.
- `sessions.js` is the hub. Other lib modules do not import it.
- `plans.js`, `hook-setup.js` and `sessions.js` reach agents through `lib/agents/index.js`, never one adapter directly.
- `status.js` does not import agents. Their prompt wording is passed in as `isWaiting`.
- Adapters may use `jsonl`, `usage`, `paths` and `changes.walk`.
- Renderer files are plain scripts sharing globals, in the order `index.html` loads them. `app.js` is last.

Nothing in the core may need tmux or WSL (CLAUDE.md).

## Strange but deliberate

- **Each terminal is parsed three times:** xterm.js in the window, one in `status.js` to read the screen, and one in the host to restore it later.
- **The PTY host outlives the UI by design, yet ends agents by default.** The process is independent. Whether agents run on is a policy on top (0003, 0004).
- **`Shell` and custom commands are "agents".** `shell` is a row in `AGENTS` with no command. Code that must treat it differently tests `agent.id === 'shell'`.
- **Resuming makes a new session** with a new id and forgets the old record (0021).
- **Hooks call `curl`**, and find the app through an environment variable (0016).
- **Agents' folders are polled**, although the project's folder is watched (0018).
- **WSL worktrees are locked and linked by a relative path**, so that git works from both sides (`git.js`).
- **HTML previews run their scripts**, in an iframe with `sandbox="allow-scripts"`. They do not pass through DOMPurify. README lists the network access this leaves as a known limit. The owner confirmed this exception on 2026-12-28 (0027).
- **`HookServer` reuses its last port and secret**, so agents left running can still reach a restarted app.

## Known gaps in the promises

Planned improvements are listed in `specs/improvements.md`.

From `poc/README.md` and the session-lifetime skill:

- If the host takes over 3 seconds to answer at startup, agents kept running stay unlisted until a session is started.
- Two busy sessions in one shared folder both list a file, unless a hook says who wrote it. C1 is open because of this.
- Copilot CLI, Codex CLI and any agent inside WSL are matched by folder and time, which can be wrong.
- Hooks do not work inside WSL.

## Not copied into decisions/

Two rows of `specs/decisions.md` are kept as short notes only: plan locations come from Claude Code's transcript (an invariant of `agent-adapters`), and a workspace is a repo or folder, with a worktree session belonging to the repo it was made from (`info.project` in `sessions.js`).
