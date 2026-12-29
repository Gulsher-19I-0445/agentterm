# An interruption or answer hands the status back to the heuristics
status: accepted
basis: stated
governs: app/lib/status.js, app/lib/agents/hooks.js
date: 2026-12-24

Source: specs/decisions.md, 2026-12-24, "An Escape, Ctrl+C or answer to a prompt hands the status back to the heuristics".

Reason given: agents send no event when they are interrupted, so the last one would stay forever.

Rejected option: none given in the source.

Follows from it: a hook status outranks every heuristic, but it can be cleared from `StatusTracker.input()` as well as by an event.
