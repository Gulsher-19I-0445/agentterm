# Prompts are matched on the rendered screen
status: accepted
basis: stated
governs: app/lib/status.js, app/lib/agents/**
date: 2026-12-22

Source: specs/decisions.md, 2026-12-22, "Needs you" prompts are matched on the rendered screen (`@xterm/headless`), not the raw stream.

Rejected: matching the raw stream. Agent UIs move the cursor and redraw, so it does not contain the prompt as readable text.

Follows from it: matchers take the non-empty lines at the bottom of the screen, not chunks of output.
