# One unreadable usage record removes all of a session's figures
status: accepted
basis: stated
governs: app/lib/usage.js, app/lib/jsonl.js, app/lib/agents/**, app/lib/plans.js, app/renderer/usage.js
date: 2026-12-24

Source: specs/decisions.md, 2026-12-24, "One usage record that cannot be read removes all figures of that session". CLAUDE.md has the wider rule: if parsing fails, show "not available", never a guessed figure.

Rejected (implied by the reason): adding up the rest. The sum would be too low without saying so.

Follows from it: a missing or odd field makes the whole tally unreadable. Any reader placed before `UsageTally` must report what it could not parse, not drop it.

Since 2026-12-28 the usage readers pass `onUnreadable` to `JsonLines.read`, so any complete line that is not JSON counts, even one that does not look like a model call: a torn line may have lost the text that says so.
