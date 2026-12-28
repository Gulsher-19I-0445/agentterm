# Resuming makes a new session and drops the old record
status: accepted
basis: stated
governs: poc/lib/sessions.js, poc/lib/session-store.js
date: 2026-12-24

Source: specs/decisions.md, 2026-12-24, "Resuming makes a new session and drops the old record".

Reason given: the old terminal may still be ending, and its exit must not be taken for the new one's.

Rejected (implied by the reason): reusing the old session's id.

Follows from it: whatever a resumed session must keep has to be in the list that `create()` copies from the record. Changes are counted from the resume.
