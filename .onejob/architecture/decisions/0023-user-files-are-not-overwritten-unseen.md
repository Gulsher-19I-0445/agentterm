# A user's file is not overwritten with changes they have not seen
status: accepted
basis: stated
governs: app/lib/sessions.js, app/lib/hook-setup.js, app/lib/presets.js, app/lib/settings.js, app/renderer/markdown-editor.js
date: 2026-12-22

Source: CLAUDE.md, Things to watch for: "never overwrite a file that changed on disk without warning. Confirm before a rollback or merge."

Reason and rejected option: not given.

Follows from it: a write carries what the user last saw, and is refused if the file holds something else (`Session.save`, `applyHooks`). Planned features that write to the user's files (D1, D2, C5) need the same.
