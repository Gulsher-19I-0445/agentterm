# The markdown editor saves only when asked, and only UTF-8
status: accepted
basis: stated
governs: app/renderer/markdown-editor.js, app/renderer/app.js, app/lib/sessions.js
date: 2026-12-24

Source: specs/decisions.md, 2026-12-24, "The markdown editor saves only when the user asks, and only UTF-8 files".

Rejected (implied by the reason): saving while typing. It would race with the agent, which edits the same file. Other encodings would be damaged.

Follows from it: no autosave. The UTF-8 test is made in the renderer (`renderOutputs`), and `Session.save()` does not repeat it, so a second caller would have to.
