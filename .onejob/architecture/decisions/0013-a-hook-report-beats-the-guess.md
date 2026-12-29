# A hook's report beats the guess of who wrote a file
status: accepted
basis: stated
governs: app/lib/changes.js, app/lib/sessions.js, app/lib/agents/hooks.js
date: 2026-12-24

Source: specs/decisions.md, 2026-12-24, "A hook's report beats the guess of who wrote a file, for 5 seconds after the write".

Reason given: a quiet agent does not look active, so a busy neighbour was credited with its file for good.

Rejected option: none given in the source.

Follows from it: `Ownership` remembers when a session became sure of a file. After 5 seconds of being sure, another session's report no longer takes the file away.
