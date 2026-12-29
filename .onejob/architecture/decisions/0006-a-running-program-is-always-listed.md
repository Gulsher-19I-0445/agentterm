# A running program is always listed
status: accepted
basis: stated
governs: app/lib/sessions.js, app/host/**, app/main.js
date: 2026-12-24

Source: specs/decisions.md, 2026-12-24, "A program the PTY host runs is always listed, even if its folder can no longer be tracked".

Reason given: an agent nobody can see or stop is worse than one without a change list.

Rejected option: none given in the source.

Follows from it: `continueTracking()` falls back to a fresh baseline and then to no tracking, and never throws. A program without session info is killed. Known gap: a host that takes over 3 seconds to answer at startup (session-lifetime skill, assumption 2).
