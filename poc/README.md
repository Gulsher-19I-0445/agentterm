# AgentTerm app

The Electron app. `../feature_map.json` lists what is done and what is missing.

```
npm install
npm start
npm test            # git, shells, PTY host, status, links
npm run test:app    # drives the real app; opens four windows for about 20 seconds
```

## Layout
- `main.js`, `preload.js`: the window and its IPC.
- `host/`: the PTY host, a separate process that owns every PTY. It uses a named pipe and a token stored in the app's data folder.
- `lib/sessions.js`: a session is a PTY, a status tracker and a change tracker.
- `lib/status.js`: works out Working, Needs you, Idle, Exited or Error from the terminal stream.
- `lib/changes.js`: what changed since the session started.
- `lib/shells.js`, `lib/paths.js`, `lib/links.js`: shells, path conversion and clickable paths.
- `lib/agents/`: one adapter per agent.
- `renderer/`: the UI, as plain scripts.

## Keys
`Ctrl+Shift+N` new session · `Ctrl+B` sidebar · `Ctrl+Alt+B` outputs · `Ctrl+PgUp/PgDn` switch session · `Ctrl+click` open a path or URL · `F12` devtools

Copy and paste follow Windows Terminal: `Ctrl+C` copies a selection, `Ctrl+V` pastes, and right-click does whichever applies.

## Known limits
- Worktrees are never cleaned up automatically. Remove them with `git worktree remove`. One made for a WSL session is locked, so run `git worktree unlock` first.
- Closing the window ends its sessions (until A5).
- Outside git, only the first 5000 files are tracked.
- HTML previews run the page's scripts in a sandboxed frame, which can still reach the network.
- A folder inside WSL opens only with isolation off. Its changes are checked every 3 seconds, and follow mode does not open them.

## Debug harness
Set `POC_SCRIPT=<file.js>` to run JS in the window after load (`window.__poc` exposes helpers). Add `POC_SCREENSHOT=<out.png>` to capture the window and quit, and `POC_DEBUG=1` to print the window's console. `test/app/` uses this.
