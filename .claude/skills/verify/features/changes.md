# Changes

The sidebar lists only the files that this session changed since it started, with live diffs. Earlier edits are left out, and other sessions' edits are grouped apart.

## Sub-features

- `changes-own` lists added, modified and deleted files (C1).
- `changes-exclude` leaves out edits made before the session.
- `changes-others` groups edits made by another session in the same folder.
- `changes-unclear` groups edits made while this session and another were both busy.
- `changes-isolated` keeps a worktree session's edits on its own branch.
- `changes-diff` shows a file's diff, and follow mode opens it by itself.

## How to get to it (user POV)

- Look at `CHANGES` in the sidebar while a session runs. Its badge shows the count.
- Click a file there to open its diff, or let follow mode open it.
- Tick `Isolate in a new git worktree and branch` when starting a session.

## Driving it with drive.js

Preconditions: baseline. `src/before.js` was edited before any session started.

- **Earlier edits are excluded.** `drive session shell`, `drive wait term '>$'`, then `drive wait '#changeList' 'No changes yet'`.
- **Edit a file.** `drive evidence changes-before`, `drive type 'Set-Content src\app.js "changed"' --enter`, then `drive wait '#changeList' 'app.js\s+src\s+M'`. The row says `M` for modified.
- **Follow.** `drive wait '#outTabs' 'app.js\s+\(diff\)'` and `drive wait '#diffHost' 'changed'`. Save with `drive evidence changes-after`.
- **Delete a file.** `drive type 'Remove-Item page.html' --enter`, then `drive wait '#changeList' 'page.html\s+D'`.
- **Confirm in git.** `git -C "$RUN/scratch/demo repo" status --short` lists `src/app.js`, `page.html` and also `src/before.js`, which the app must not show.
- **Another session's edit.** `drive session shell`, `drive wait term '>$'`, `sleep 3.5`, `drive type 'Set-Content src\theirs.js x' --enter`, then `drive wait '#changeList' 'theirs.js'`. Return with `drive press Ctrl+PageUp`, then `drive wait '#changeList' 'Likely from other sessions \(1\)'`.
- **Show it.** `drive click '#changeList .others'`, then `drive wait '#changeList' 'theirs.js'`.
- **An unclear edit.** In both sessions run `1..80 | % { $_; Start-Sleep -Milliseconds 100 }`, and in the second also write `src\both.js` halfway. `drive wait '#changeList' 'Could be from another session \(1\)'` in each.
- **Isolated session.** `drive session shell --isolate`, `drive wait term '>$'`, `drive wait '#sessionList .selected' 'agent/shell-'`, `drive type 'Set-Content only-here.txt x' --enter`, then `drive wait '#changeList' 'only-here.txt'`. `git -C "$RUN/scratch/demo repo" worktree list` shows the `agent/shell-` branch, and `test ! -e "$RUN/scratch/demo repo/only-here.txt"` succeeds. Finish with `drive evidence changes-isolated`.

## Gotchas

- A session counts as active for 3 seconds after its last output or input. The `sleep 3.5` lets the first session go quiet. Without it, the edit goes to `Could be from another session` in both.
- Two sessions writing to one folder at the same moment can't be told apart without hooks, so neither lists the file as its own, and follow mode does not open it.
- Clicking the sidebar takes focus from the terminal. Click `.term-pane.active` before typing again.
- Closing an isolated session keeps its worktree if it has changes.
