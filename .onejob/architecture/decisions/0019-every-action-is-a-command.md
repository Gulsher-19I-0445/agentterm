# Every action is a row in one command table
status: accepted
basis: stated
governs: app/renderer/**
date: 2026-12-24

Source: specs/decisions.md, 2026-12-24, "Every action is a row in one command table, and buttons only name a command". A9 has the same acceptance criterion.

Reason given: a button cannot do something the palette does not offer.

Rejected option: none given in the source.

Follows from it: a new button gets `data-act` and a row in `COMMANDS` or `availableCommands()`. Clicks that carry a target, such as a session, file or folder, use other `data-*` attributes in `wire()`, and each still needs a command that does the same.
