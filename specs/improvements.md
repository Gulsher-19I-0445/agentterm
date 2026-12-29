# Improvements

Found while working on something else, and not started. Remove a row once it is done. New features belong in `feature_map.json`.

| # | Found | Improvement | Why | Where |
|---|---|---|---|---|
| 3 | 2026-12-28 | While agents run on after the window closes, show it outside the app and offer to end them, for example with a tray icon | Nothing on screen shows them, and ending them means opening the app again | `poc/main.js` |
| 4 | 2026-12-28 | Block network access in HTML previews, with a button that allows it for one page | Follow mode is on by default and opens HTML an agent writes, so its scripts run and can reach the network without a click | `poc/renderer/app.js`, `poc/main.js` |
| 5 | 2026-12-28 | Let each adapter name its own home-folder variable | The list in shared code is an oversight. A new agent would need an edit there to work in WSL | `poc/lib/shells.js` `HOME_VARS`, `poc/lib/agents/` |
| 6 | 2026-12-28 | Give "Delete comment" a command | Every action should be in the command table | `poc/renderer/comments.js`, `poc/renderer/commands.js` |
| 7 | 2026-12-28 | Match Copilot CLI sessions by process id | 1.0.129 writes `inuse.<pid>.lock`. Matching by folder and time can pick the wrong session | `poc/lib/agents/copilot.js` |
| 8 | 2026-12-28 | Mark the 2026-12-22 "Closing the window ends its sessions" decision as replaced by A5, and correct "For G5" to G6 in A5's notes | Both mislead a reader | `specs/decisions.md`, `feature_map.json` |
| 10 | 2026-12-28 | Make the test `a plan stays after its agent exits` reliable | It sometimes times out in a full `npm test` on a busy computer, waiting for the plan to reach its session, and passes when its file runs alone. Likely cause, not proven: the fake agent exits after 4 seconds, before a slowed-down app has found it | `poc/test/plans.test.js`, `poc/test/fake-agent.js` |
| 11 | 2026-12-29 | Do not report an error when `End them` ends a PTY host whose child exits at that moment | `taskkill /T` fails with code 128 if a process in the tree has already gone, and `PtyHost.end` passes that on. It fails `an agent that ran on is not lost while the address of its host cannot be read` now and then: 2 of 9 runs on 2026-12-29, with this error read in one of them | `poc/host/client.js` `PtyHost.end` |
| 12 | 2026-12-29 | Keep `npm run test:app` going when a part's temporary folder cannot be deleted | One `EPERM` from `fs.rmSync` ends the runner, so the other parts report nothing and leave their folders behind | `poc/test/app/run.js` |
