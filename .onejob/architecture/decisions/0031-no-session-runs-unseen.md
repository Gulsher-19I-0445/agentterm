# No session runs unseen or without an easy way to close it
status: accepted
basis: stated
governs: app/main.js, app/lib/sessions.js, app/host/**, app/renderer/**
date: 2026-12-28

Source: specs/decisions.md, 2026-12-28. The owner said no session should run without the user knowing, or without an easy way to close it.

Rejected option: none given.

Extends 0003 and 0006 to the time after the window closes. Two known gaps, both only with `keepAgentsRunning` on (specs/improvements.md, 2 and 3): a slow PTY host at startup leaves running agents unlisted, and nothing outside the window shows or ends them.
