# Panes

A user sees up to four sessions at once, and makes any one of them fill the center for a moment.

## Sub-features

- `pane-layout` shows one session, two side by side, two stacked, or a 2x2 grid (A4).
- `pane-size` gives the program in each pane the pane's real size (A4).
- `pane-maximize` fills the center with the active pane and puts it back (A4).

## How to get to it (user POV)

- Click a layout button at the right of the title bar, or run `Split Side by Side`, `Split Top and Bottom`, `Show a 2x2 Grid` or `Show One Session` from the palette.
- Click a pane to make its session active. Click a session that isn't visible to show it in the active pane.
- Press `Ctrl+Shift+Enter`, or click the button in the pane's title.

## Driving it with drive.js

Preconditions: baseline, and three shell sessions with prompts.

- **Show a grid.** `drive click '#titlebar [data-act="grid"]'`, then `drive wait '.pane-empty' 'Start'`. Three panes and an empty one are visible.
- **Use a pane.** `drive click '.term-pane.shown .pane-title' --text 'main 2'`, `drive type 'cls; $Host.UI.RawUI.WindowSize.Width' --enter`. The number is about half the width it gives with one session shown.
- **Maximize.** `drive press Ctrl+Shift+Enter`. `drive read '.pane-title .label'` prints one name. Press it again and it prints three.

## Gotchas

- `term` in the driver means the active pane.
- After a pane gets narrower, Windows PowerShell 5.1 can draw the next command over the end of its prompt. The command still runs. `cls` clears it.
