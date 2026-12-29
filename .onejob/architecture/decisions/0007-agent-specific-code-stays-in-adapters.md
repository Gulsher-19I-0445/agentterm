# Agent-specific code stays in that agent's adapter
status: accepted
basis: stated
governs: app/lib/**, app/host/**, app/renderer/**, app/main.js
date: 2026-12-22

Source: CLAUDE.md, Architecture rules, and feature_map.json `architecture_notes`. It covers the resume command, plan folder, transcript format, hook setup and usage data.

Reason given: A6, B1, E2 and E4 all read from it.

Rejected option: none given in the source.

Known violation: `HOME_VARS` in `app/lib/shells.js`. The owner confirmed on 2026-12-28 that it is an oversight, not an exception (specs/improvements.md, 5).

Follows from it: other code goes through `lib/agents/index.js`. Wording that any CLI may print lives in `agents/prompts.js`, and hooks for agents that use Claude Code's event names in `agents/hooks.js`.
