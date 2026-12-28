# Hooks post with curl to an address each session gets
status: accepted
basis: stated
governs: poc/lib/hook-server.js, poc/lib/hook-setup.js, poc/lib/agents/hooks.js, poc/lib/sessions.js
date: 2026-12-24

Source: specs/decisions.md, 2026-12-24, "Hooks post to a loopback HTTP port with curl, at an address each session gets in AGENTTERM_HOOKS".

Reason given: curl starts fast and comes with Windows. Without the variable a hook does nothing, so agents outside AgentTerm are not affected.

Rejected option: none given in the source.

Follows from it: the address holds a secret, and is kept across restarts for agents that run on. An installed hook command holds the variable's name, so renaming the variable breaks installed hooks and stops `isOurs()` from recognising them for removal.
