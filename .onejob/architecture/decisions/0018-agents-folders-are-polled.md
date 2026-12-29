# Agents' folders are polled every second, not watched
status: accepted
basis: stated
governs: app/lib/plans.js, app/lib/agents/**, app/lib/jsonl.js
date: 2026-12-22

Source: specs/decisions.md, 2026-12-22, "Agents' folders are checked every second instead of watched".

Rejected: watching. Folders inside WSL cannot be watched from Windows, and one way is simpler than two.

Follows from it: `records()` runs every second for each agent, so it must read only what was added (`JsonLines`) and remember what it has settled.
