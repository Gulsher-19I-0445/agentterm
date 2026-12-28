# A write that may be another session's is grouped, not hidden
status: accepted
basis: stated
governs: poc/lib/changes.js, poc/lib/sessions.js, poc/renderer/app.js
date: 2026-12-22

Source: specs/decisions.md, 2026-12-22: in a shared folder, a write made while only another session was active goes under "Likely from other sessions".

Rejected: hiding it. The file system does not say who wrote a file, and hiding a session's own change is worse than showing someone else's.

Follows from it: when both sessions are active, both list the file. C1 stays open because of that.
