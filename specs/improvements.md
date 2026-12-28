# Improvements

Found while mapping the architecture, and not started. Remove a row once it is done. New features belong in `feature_map.json`.

| # | Found | Improvement | Why | Where |
|---|---|---|---|---|
| 2 | 2026-12-28 | When the PTY host is slow to answer at startup, say so and keep trying | After 3 seconds the app gives up, and agents kept running stay unlisted until a session is started | `poc/lib/sessions.js` `reattach()`, `poc/host/client.js` |
| 3 | 2026-12-28 | While agents run on after the window closes, show it outside the app and offer to end them, for example with a tray icon | Nothing on screen shows them, and ending them means opening the app again | `poc/main.js` |
| 4 | 2026-12-28 | Block network access in HTML previews, with a button that allows it for one page | Follow mode is on by default and opens HTML an agent writes, so its scripts run and can reach the network without a click | `poc/renderer/app.js`, `poc/main.js` |
| 5 | 2026-12-28 | Let each adapter name its own home-folder variable | The list in shared code is an oversight. A new agent would need an edit there to work in WSL | `poc/lib/shells.js` `HOME_VARS`, `poc/lib/agents/` |
| 6 | 2026-12-28 | Give "Delete comment" a command | Every action should be in the command table | `poc/renderer/comments.js`, `poc/renderer/commands.js` |
| 7 | 2026-12-28 | Match Copilot CLI sessions by process id | 1.0.129 writes `inuse.<pid>.lock`. Matching by folder and time can pick the wrong session | `poc/lib/agents/copilot.js` |
| 8 | 2026-12-28 | Mark the 2026-12-22 "Closing the window ends its sessions" decision as replaced by A5, and correct "For G5" to G6 in A5's notes | Both mislead a reader | `specs/decisions.md`, `feature_map.json` |
