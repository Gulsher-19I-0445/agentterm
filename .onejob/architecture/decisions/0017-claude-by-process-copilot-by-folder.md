# Claude Code is linked by process, Copilot CLI by folder and time
status: accepted
basis: stated
governs: app/lib/plans.js, app/lib/processes.js, app/lib/agents/**
date: 2026-12-22

Source: specs/decisions.md, 2026-12-22, "A Claude Code plan is linked to a session by tracing its process to our terminal. Copilot CLI is linked by folder and launch time".

Reason given: tracing is exact, even with another Claude open in the same folder. Copilot CLI 0.0.400 recorded no process id.

Rejected option: none given in the source.

May have outlived its reason for Copilot CLI: the row says 1.0.129 writes `inuse.<pid>.lock`, so it could be traced too. Codex CLI, and any agent inside WSL, are also matched by folder and time.
