# Sessions

A user starts any CLI agent or a plain shell in a folder, sees at a glance which sessions are working, waiting or finished, and switches between or closes them.

## Sub-features

- `session-start` starts an agent, shell or custom command from the dialog (A1).
- `session-shell` runs it in the chosen shell (G1).
- `session-error` explains why a session can't start.
- `session-status` shows Working, Needs you, Idle, Exited or Error (A1, A2).
- `session-name` names a session from its branch, then its first prompt, or what the user picks (A10).
- `session-switch` and `session-close` change or end the active session.

## How to get to it (user POV)

- Press `Ctrl+Shift+N`.
- Click `Start an agent session…` in the title bar, the `+` beside the terminal tabs or the `+` beside `SESSIONS`.
- On the welcome page, click `New <agent> session` or a recent folder.
- Switch by clicking a sidebar row or terminal tab, or with `Ctrl+PageUp` and `Ctrl+PageDown`.

## Driving it with drive.js

Preconditions: baseline.

- **Open from the welcome page.** `drive click '#welcome [data-start="shell"]'`. Then `drive wait '#newSessionDialog' 'New Agent Session'` matches.
- **See an error.** `drive fill '#folderInput' 'C:\nope'`, `drive click '#startBtn'`, then `drive wait '#dialogError' 'Folder not found'`.
- **Cancel.** `drive press Escape`. `drive read '#newSessionDialog'` prints `(nothing visible)`.
- **Choose a shell.** `drive press Ctrl+Shift+N`, `drive click '#agentPicker [data-agent="shell"]'`, `drive click '#shellInput'`, `drive type Git`, `drive press Enter`. `drive wait '#shellInput' '^Git Bash$'` matches.
- **Start in Git Bash.** `drive click '#isolateInput'`, `drive click '#startBtn'`, then `drive wait term '\$ *$'`. `drive wait '#sessionList .selected' 'main · 0 changes'` matches.
- **Start in PowerShell.** `drive press Ctrl+Shift+N`, `drive click '#shellInput'`, `drive type Windows`, `drive press Enter`, `drive wait '#shellInput' 'Windows PowerShell'`, `drive click '#startBtn'`, then `drive wait term '>$'`. `drive wait '#sessionList .selected' '^Shell 2'` matches.
- **Working.** `drive type '1..12 | % { "tick $_"; sleep -m 200 }' --enter`, then `drive wait '#sessionList .selected' Working --timeout 2000`. It must match within 2 seconds, then `drive wait '#sessionList .selected' Idle`.
- **Needs you.** `drive type '$x = Read-Host "Overwrite? [y/n]"' --enter`, then `drive wait '#sessionList .selected' 'Needs you'`. Save the proof with `drive evidence needs-you`. Answer with `drive type y --enter`, then `drive wait '#sessionList .selected' Idle`.
- **Switch.** `drive press Ctrl+PageUp`, then `drive wait '#sessionList .selected' '^Shell (Idle|Working)'`. Go back with `drive click '#termTabs .tab' --text 'Shell 2'`, then `drive wait '#sessionList .selected' '^Shell 2'`.
- **Exit with an error.** `drive type 'exit 3' --enter`, then `drive wait '#sessionList .selected' Error`. `drive wait term 'exited with code 3'` matches.
- **Close.** `drive click '#sessionList .selected [data-close]'`, then `drive wait '#sessionList' '^Shell (Idle|Working)'`. `drive read '#sessionList'` no longer lists `Shell 2`. Finish with `drive evidence one-left`.

- **Name from a prompt.** `drive session custom --command "node -e \"process.stdin.on('data',()=>{});console.log('up')\""`, `drive wait term '^up'`, `drive type 'Add dark mode' --enter`. `drive wait '#sessionList .selected' 'Add dark mode'` matches.
- **Rename.** `drive press Ctrl+Shift+P`, `drive type rename`, `drive press Enter`, `drive type 'Dev server'`, `drive press Enter`. `drive wait '#sessionList .selected' 'Dev server'` matches.

## Gotchas

- `drive session` leaves out the shell choice and clears isolation unless given `--isolate`. Use the steps above to test the dialog itself.
- The dialog remembers the shell, and the isolation box keeps its last state until the app closes.
- A row can show Idle before its shell has drawn a prompt. Wait for the prompt too.
- Switching sessions makes the terminal redraw, so the row can show Working for a moment.
- Agents marked `not found in this shell` can still be started. The shell then reports the missing command.
- The agents listed as installed are the user's real ones. Don't start one without asking: it may use their account. Use `fake-agent.js`, as in [Agent plans](agent-plans.md).
