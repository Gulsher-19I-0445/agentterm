# The PTY host sends a parsed screen, not the raw output
status: accepted
basis: stated
governs: app/host/**, app/lib/status.js, app/lib/sessions.js
date: 2026-12-24

Source: specs/decisions.md, 2026-12-24, "The PTY host keeps a parsed copy of each terminal and sends its screen, not the raw output".

Rejected: replaying raw output. It repeats the program's questions to the terminal, and the answers would arrive as typing.

Follows from it: output that arrives while a screen is being read is held back and sent after it, so nothing is lost or doubled. Modes the serializer leaves out are added by hand in `Screen`.
