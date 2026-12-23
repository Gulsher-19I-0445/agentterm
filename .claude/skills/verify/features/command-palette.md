# Command palette

A user runs any action from the keyboard, also while the terminal has focus.

## Sub-features

- `palette-filter` narrows the list to commands that contain every typed word (A9).
- `palette-run` runs the selected command and gives the terminal focus again (A9).
- `session-hotkeys` go to a session by number or in order (A9).

## How to get to it (user POV)

- Press `Ctrl+Shift+P`.
- Click the list button near the bottom of the activity bar.
- Go to a session with `Ctrl+1` to `Ctrl+9`, or `Ctrl+PageUp` and `Ctrl+PageDown`.

## Driving it with drive.js

Preconditions: baseline, and two shell sessions with prompts.

- **Go to the first session.** `drive press Ctrl+1`. `drive wait '#sessionList .selected' '^Shell '` matches, without a number in the title.
- **Run a command.** `drive press Ctrl+Shift+P`, `drive type 'toggle sid'`, `drive press Enter`. `drive read '#sidebar'` prints `(nothing visible)`.
- **Focus is back.** `drive type 'echo typed-ok' --enter`, then `drive wait term '^typed-ok'`.
- **Use the mouse.** `drive click '#activitybar [data-act="palette"]'`, then `drive click '#pickList .qi-item' --text 'Close Session'`. One session is left.

## Gotchas

- Only commands that apply now are listed. `Open Changes` needs a preview to be open, for example.
- Shortcuts do nothing while the New Agent Session dialog is open.
