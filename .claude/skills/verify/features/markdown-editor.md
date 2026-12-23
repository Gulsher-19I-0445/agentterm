# Markdown editor

A user edits a markdown document beside its live preview.

## Sub-features

- `edit-preview` shows the typed text in the preview (B7).
- `edit-save` writes to disk, and asks first if the file changed there meanwhile (B7).

## How to get to it (user POV)

- The pencil in the output toolbar, or `Edit Markdown` in the palette. Ctrl+S saves.

## Driving it with drive.js

- **Edit.** Write `docs/spec.md` in the demo repo, `drive click '#artifactList' --text spec.md`, `drive click '#outActions [data-act="edit"]'`, `drive click '#mdEditor .view-line' --text 'First'`, `drive type ' more'`. `#mdBody` shows it, and the tab has a dot.
- **Save.** `drive press Ctrl+S`, then look at the file with `xxd`. Line endings and a byte-order mark stay as they were.
- **Conflict.** Type again, then append to the file from Bash. `drive wait '#mdConflict' 'changed on disk'`.

## Gotchas

- Overwriting asks in a native dialog that the driver can't reach. `test:app` covers it.
- `drive stop` closes the window with unsaved edits, because the app's own question is answered for it.
