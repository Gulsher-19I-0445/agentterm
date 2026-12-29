# AgentTerm app

The Electron app. `../feature_map.json` lists what is done and what is missing.

```
npm install
npm start
npm test            # git, shells, PTY host, status, links, plans
npm run test:app    # drives the real app on a hidden desktop, for about a minute
```

## Layout
- `main.js`, `preload.js`: the window and its IPC.
- `host/`: the PTY host, a separate process that owns every PTY. It uses a named pipe and a token stored in the app's data folder.
- `lib/sessions.js`: a session is a PTY, a status tracker and a change tracker.
- `lib/status.js`: works out Working, Needs you, Idle, Exited or Error from the terminal stream.
- `lib/changes.js`: what changed since the session started.
- `lib/shells.js`, `lib/paths.js`, `lib/links.js`: shells, path conversion and clickable paths.
- `lib/plans.js`: finds the conversations and plans agents keep in their own folders and links each to its session.
- `lib/pull-request.js`: commits, pushes and opens a session's pull request, and follows its checks.
- `lib/session-store.js`: remembers sessions in `sessions.json`, so they can be resumed.
- `lib/groups.js`: named groups of open sessions, in `groups.json`.
- `lib/json-file.js`: reads and writes those two files and `settings.json`, and starts without one it cannot read.
- `lib/prompt-line.js`: the prompt a user submits, read from their key presses. It names the session.
- `lib/settings.js`: the user's settings, in `settings.json`.
- `lib/presets.js`: launch presets, in `presets.json` in the app's data folder. The file can be edited by hand.
- `lib/hook-server.js`, `lib/hook-setup.js`: receive agents' hook events on a loopback port, and install or remove the hooks.
- `lib/agents/`: one adapter per agent.
- `renderer/`: the UI, as plain scripts. Every action is a row in `commands.js`, which buttons, shortcuts and the palette share.

## Keys
`Ctrl+Shift+P` all commands · `Ctrl+Shift+P` then `1`-`9` launch a preset · `Ctrl+Shift+N` new session · `Ctrl+Shift+W` close session · `Ctrl+Shift+Enter` maximize a pane · `Ctrl+B` sidebar · `Ctrl+Alt+B` outputs · `Ctrl+1`-`Ctrl+9` go to session · `Ctrl+PgUp/PgDn` switch session · `Ctrl+click` open a path or URL · `F12` devtools

Copy and paste follow Windows Terminal: `Ctrl+C` copies a selection, `Ctrl+V` pastes, and right-click does whichever applies.

## Settings
Agents end when the app closes or crashes, so none keeps spending tokens unseen. Their sessions move to `Previous`, where they can be resumed.

To let them run on, choose `Keep Agents Running When the App Closes` in the palette. The next start then shows them again, and `End All Sessions and Quit` ends them. While this is on, the status bar says `Agents outlive the app`. Click that to turn it off.

The choice is `keepAgentsRunning` in `settings.json`, in the app's data folder.

## Known limits
- Worktrees are never cleaned up automatically. Remove them with `git worktree remove`. One made for a WSL session is locked, so run `git worktree unlock` first.
- In a shared folder, a file written while two sessions are busy is listed in both as `Could be from another session`, unless an agent's hook says who wrote it. Pull requests leave it out.
- An agent without hooks that prints nothing for 3 seconds seems quiet. A file it writes then, in a shared folder where another session is busy, is listed as the other session's.
- With agents kept running, files changed in a shared folder while the app is closed could be from any session there, because nothing saw who was active. A session that ended in that time is not counted.
- Closing the window while an isolated session is still starting can leave its `agent/...` branch behind, usually with its worktree. No agent runs in it. Remove the branch with `git branch -D`, after its worktree if there is one.
- If the PTY host takes more than 3 seconds to answer when the app starts, or its `pty-host.json` is locked, the window opens without the agents kept running, and says so. It lists them once the host answers. No session can start until then, or until you choose `End them`. That does not work while the file is locked.
- A session started in another session's worktree is listed under the original repo only while some session of that worktree is open or listed under `Previous`.
- A resumed session lists only what changed since it was resumed.
- Copilot CLI and Codex CLI conversations are matched by folder and time, so with two in one folder the wrong one can be resumed.
- Pull requests need the GitHub CLI and a remote named `origin`. A session has one pull request. Later commits are pushed by the user or the agent.
- Hooks work for agents in Windows shells, not inside WSL.
- UTF-16 text files show as "Binary file changed" instead of a diff. Windows PowerShell 5.1 writes UTF-16 when output is redirected with `>`.
- Outside git, only the first 5000 files are tracked.
- Copilot CLI, and any agent inside WSL, is not matched by process id yet. Its plans go to the session in the same folder that started before it. An agent run in another terminal in that folder can be mistaken for ours.
- HTML previews run the page's scripts in a sandboxed frame without network access. `Allow Network` turns it on for one page until its tab is closed, also when the agent changes the page.
- An HTML preview does not load other local files, such as a stylesheet or image next to the page.
- A folder inside WSL opens only with isolation off. Its changes are checked every 3 seconds, and follow mode does not open them.

## Debug harness
Set `AGENTTERM_SCRIPT=<file.js>` to run JS in the window after load (`window.__agentterm` exposes helpers). Add `AGENTTERM_SCREENSHOT=<out.png>` to capture the window and quit, and `AGENTTERM_DEBUG=1` to print the window's console. `test/app/` uses this.
