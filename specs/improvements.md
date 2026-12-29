# Improvements

Found while working on something else, and not started. Remove a row once it is done. New features belong in `feature_map.json`.

| # | Found | Improvement | Why | Where |
|---|---|---|---|---|
| 3 | 2026-12-28 | While agents run on after the window closes, show it outside the app and offer to end them, for example with a tray icon | Nothing on screen shows them, and ending them means opening the app again | `app/main.js` |
| 5 | 2026-12-28 | Let each adapter name its own home-folder variable | The list in shared code is an oversight. A new agent would need an edit there to work in WSL | `app/lib/shells.js` `HOME_VARS`, `app/lib/agents/` |
| 6 | 2026-12-28 | Give "Delete comment" a command | Every action should be in the command table | `app/renderer/comments.js`, `app/renderer/commands.js` |
| 7 | 2026-12-28 | Match Copilot CLI sessions by process id | 1.0.129 writes `inuse.<pid>.lock`. Matching by folder and time can pick the wrong session | `app/lib/agents/copilot.js` |
| 8 | 2026-12-28 | Mark the 2026-12-22 "Closing the window ends its sessions" decision as replaced by A5, and correct "For G5" to G6 in A5's notes | Both mislead a reader | `specs/decisions.md`, `feature_map.json` |
| 12 | 2026-12-29 | Keep `npm run test:app` going when a part's temporary folder cannot be deleted | One `EPERM` from `fs.rmSync` ends the runner, so the other parts report nothing and leave their folders behind | `app/test/app/run.js` |
| 13 | 2026-12-29 | Let an HTML preview load the files next to it | Chromium refuses every local file to a sandboxed page, so a page with its own stylesheet, script or images shows without them | `app/renderer/html-preview.js` |
| 14 | 2026-12-29 | Find out whether change tracking can make an agent's write fail | Once in the app tests on 2026-12-29, PowerShell's `Add-Content` failed because the file was "being used by another process", right after an earlier change to it. Not proven: a virus scanner could hold it too | `app/lib/changes.js`, `app/lib/git.js` |
| 15 | 2026-12-29 | Make the unit tests that start real shells pass every time | On 2026-12-29 the full suite failed in 2 of 5 runs on `main`, with a different test each time: `reattach` (a session that should have ended after 4 s had not) and `resume` (timed out) | `app/test/reattach.test.js`, `app/test/resume.test.js`, `app/test/plans.test.js` |
