# Launch presets

A user saves the answers of the New Agent Session dialog under a name, and starts that session again in two keystrokes.

## Sub-features

- `preset-save` saves the agent, command, shell, folder and isolation as a preset (A8).
- `preset-launch` starts a session from a preset (A8).
- `preset-edit` changes or deletes one (A8).

## How to get to it (user POV)

- Press `Ctrl+Shift+N`, fill in the dialog and click `Save as Preset…`. Or run `New Preset…` from the palette.
- Launch with `Ctrl+Shift+P` and then the preset's number, or click it on the welcome page.
- Run `Edit Preset: <name>…` or `Delete Preset: <name>` from the palette.

## Driving it with drive.js

Preconditions: baseline.

- **Save one.** `drive press Ctrl+Shift+N`, `drive click '#agentPicker [data-agent="shell"]'`, `drive fill '#commandInput' 'echo preset-ran'`, `drive click '#isolateInput'`, `drive click '#asPresetBtn'`, `drive type 'My preset'`, `drive press Enter`. `drive wait '#welcome' 'My preset'` matches.
- **Launch it.** `drive press Ctrl+Shift+P`, `drive press 1`, then `drive wait term '^preset-ran'`.
- **Check the file.** `cat "$RUN/scratch/profile/presets.json"` shows the preset.

## Gotchas

- `Delete Preset` asks in a native dialog that the driver can't reach. `test:app` covers it.
- Without a folder, a preset starts in the active session's folder, or the last one used.
- To test with `pwsh` where it isn't installed, put a portable copy first on `PATH` before `drive launch`.
