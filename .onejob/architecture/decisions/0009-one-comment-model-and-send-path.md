# Documents and diffs share one comment model and one send path
status: accepted
basis: stated
governs: app/renderer/comments.js, app/renderer/app.js, app/renderer/commands.js
date: 2026-12-22

Source: CLAUDE.md, Architecture rules ("Don't build a second one"), and feature_map.json `architecture_notes` (B5, D4).

Reason and rejected option: not given.

Follows from it: a comment is `{ rel, line, isOld, quote, text, sent }`, with `line` null for text selected in a document. New feedback features add to `s.comments` and use `comments.send()`.
