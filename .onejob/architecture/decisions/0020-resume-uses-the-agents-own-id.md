# A session is resumed with the id read from the agent's files
status: accepted
basis: stated
governs: poc/lib/agents/**, poc/lib/plans.js, poc/lib/sessions.js
date: 2026-12-24

Source: specs/decisions.md, 2026-12-24, "A session is resumed with the conversation id read from the agent's own files, not one we choose at launch".

Rejected: choosing an id at launch. Claude Code starts a new conversation on /clear, and Codex cannot be given an id.

Follows from it: resuming is only as good as the matching in 0017. The id comes from an untrusted file, so `resumeCommand()` checks it before it goes into a shell command.
