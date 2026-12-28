# Sessions that survive restarts

By default agents end when the window closes or the app crashes. A user can choose to keep them running, and then the next start shows them again.

## Sub-features

- `restart-default` ends every agent with the app, and lists its session under `Previous` (A5).
- `restart-setting` lets the user keep agents running (A5).
- `restart-list` lists every session that still runs, with its name and project (A5).
- `restart-screen` restores the screen and scrollback (A5).
- `restart-changes` still compares with the files as they were when the session began (C1).
- `restart-end` ends all agents and quits (A5).
- `restart-unanswered` says so when the PTY host does not answer, and lists its agents once it does (A5).

## How to get to it (user POV)

- `Keep Agents Running When the App Closes` and `End Agents When the App Closes` in the palette. While they are kept, the status bar says `Agents outlive the app`, and a click there turns it off.
- Close the window and start the app again.
- `End All Sessions and Quit` in the palette, while agents are kept running.

## Driving it with drive.js

- **By default.** Run a loop that appends to a file, `drive restart` with and without `--crash`, and check that the file stops growing.
- **Turn the setting on.** Run `Keep Agents Running` from the palette, then `drive wait '#statusRight' 'outlive'`. The steps below need it.
- **Close and reopen.** `drive session shell`, print something, `drive restart`, then `drive read '#sessionList'`, `drive read term` and type again.
- **Crash.** `drive restart --crash` ends the app's process instead.
- **During work.** With `real-agents.sh`, send `wait 6` and restart at once. The answer arrives in the new window.
- **End all.** Run the command from the palette. `drive press Enter` reports that the app closed. `drive stop` then finds no leftover sessions.

- **A host that does not answer.** Hold the profile's `pty-host.json` open without sharing, from PowerShell, and `drive restart`. Wait for `#sessionList` to match `do not answer`, let go of the file, and wait for the session. `End them` asks in a native box, which the driver cannot reach.

## Gotchas

- Open output tabs, comments and pane layouts are not kept.
