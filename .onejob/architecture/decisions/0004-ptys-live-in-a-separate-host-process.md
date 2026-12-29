# PTYs live in a separate host process
status: accepted
basis: stated
governs: app/host/**, app/main.js, app/lib/sessions.js
date: 2026-12-22

Source: CLAUDE.md, Architecture rules ("Don't add code that ties a PTY's lifetime to the UI"), and feature_map.json `architecture_notes`.

Reason given: A5 (surviving restarts) and G2 (SSH and WSL) both build on it, and retrofitting it later is expensive.

Rejected option: none given in the source.

Read together with 0003: by default the host does end PTYs when the UI goes. That is a policy the client sets with one message. The process, socket and reattach path stay independent of the UI. The owner's condition, stated 2026-12-28, is in 0031: no session runs unseen or without an easy way to close it. Ending agents by default fits that.
