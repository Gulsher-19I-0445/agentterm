# Closing the window ends its sessions
status: superseded by 0003
basis: stated
governs: app/main.js, app/lib/sessions.js, app/host/**
date: 2026-12-22

Source: specs/decisions.md, 2026-12-22, "Closing the window ends its sessions, and sessions left by a crashed UI are ended at the next start". The row is still in the table without a note that later rows overtook it.

Reason given: nothing could show such sessions until A5 added reattaching.

A5 removed that reason. Ending on close is still the default today, but for the reason in 0003. The crash half no longer describes the code: the host now ends what a crashed app left as soon as the connection drops (`host.js`, socket `close`), not at the next start.
