# Sessions that survive restarts

A user closes the window, or the app crashes, and the agents run on. The next start shows them again.

## Sub-features

- `restart-list` lists every session that still runs, with its name and project (A5).
- `restart-screen` restores the screen and scrollback (A5).
- `restart-changes` still compares with the files as they were when the session began (C1).
- `restart-end` ends all agents and quits (A5).

## How to get to it (user POV)

- Close the window and start the app again.
- `End All Sessions and Quit` in the palette.

## Driving it with drive.js

- **Close and reopen.** `drive session shell`, print something, `drive restart`, then `drive read '#sessionList'`, `drive read term` and type again.
- **Crash.** `drive restart --crash` ends the app's process instead.
- **During work.** With `real-agents.sh`, send `wait 6` and restart at once. The answer arrives in the new window.
- **End all.** Run the command from the palette. `drive press Enter` reports that the app closed. `drive stop` then finds no leftover sessions.

## Gotchas

- Open output tabs, comments and pane layouts are not kept.
