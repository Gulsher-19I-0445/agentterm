# Comments are pasted as one message
status: accepted
basis: stated
governs: app/renderer/comments.js
date: 2026-12-24

Source: specs/decisions.md, 2026-12-24, "Comments are pasted into the terminal with bracketed paste, and joined into one line when the program has none".

Reason given: a pasted message arrives whole in every agent. Without bracketed paste, each line break would send a separate message.

Rejected option: none given in the source.

Follows from it: quotes lose their control characters, since one could end the paste and be run. A shell prompt, or an agent waiting for an answer, asks the user first.
