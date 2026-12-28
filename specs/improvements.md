# Improvements

Found while working on something else, and not started. Remove a row once it is done. New features belong in `feature_map.json`.

| # | Found | Improvement | Why | Where |
|---|---|---|---|---|
| 2 | 2026-12-28 | When the PTY host does not answer at startup, say so and keep trying, and never replace the address of a host that still runs | After 3 seconds the app gives up, and agents kept running stay unlisted until a session is started. If the host does not answer then either, `PtyHost.open()` starts a new host and overwrites `pty-host.json`. The agents then run on unlisted, also after later starts. Confirmed by pausing the host process | `poc/lib/sessions.js` `reattach()`, `poc/host/client.js` `find()`, `open()` |
| 3 | 2026-12-28 | While agents run on after the window closes, show it outside the app and offer to end them, for example with a tray icon | Nothing on screen shows them, and ending them means opening the app again | `poc/main.js` |
| 4 | 2026-12-28 | Block network access in HTML previews, with a button that allows it for one page | Follow mode is on by default and opens HTML an agent writes, so its scripts run and can reach the network without a click | `poc/renderer/app.js`, `poc/main.js` |
| 5 | 2026-12-28 | Let each adapter name its own home-folder variable | The list in shared code is an oversight. A new agent would need an edit there to work in WSL | `poc/lib/shells.js` `HOME_VARS`, `poc/lib/agents/` |
| 6 | 2026-12-28 | Give "Delete comment" a command | Every action should be in the command table | `poc/renderer/comments.js`, `poc/renderer/commands.js` |
| 7 | 2026-12-28 | Match Copilot CLI sessions by process id | 1.0.129 writes `inuse.<pid>.lock`. Matching by folder and time can pick the wrong session | `poc/lib/agents/copilot.js` |
| 8 | 2026-12-28 | Mark the 2026-12-22 "Closing the window ends its sessions" decision as replaced by A5, and correct "For G5" to G6 in A5's notes | Both mislead a reader | `specs/decisions.md`, `feature_map.json` |
| 9 | 2026-12-28 | Tell a `pty-host.json` that cannot be read from one that is not there, and try again | If the file is locked when the app starts, agents kept running are not listed, and starting a session fails with `EBUSY`. They are listed once the file is free and a session is started. Confirmed by locking the file. `lib/json-file.js` does not cover it, because the host's client reads it | `poc/host/client.js` `find()`, `open()` |
| 10 | 2026-12-28 | Make the test `a plan stays after its agent exits` reliable | It sometimes times out in a full `npm test` on a busy computer, waiting for the plan to reach its session, and passes when its file runs alone. Likely cause, not proven: the fake agent exits after 4 seconds, before a slowed-down app has found it | `poc/test/plans.test.js`, `poc/test/fake-agent.js` |
| 11 | 2026-12-28 | Compare the session-lifetime model with the code as it is now, then move its sync commit | The check passes but exits with 2, because `host.js`, `sessions.js` and `main.js` changed after `f5d6b6f`. Until then its pass does not cover those changes | `.claude/skills/session-lifetime/` |
