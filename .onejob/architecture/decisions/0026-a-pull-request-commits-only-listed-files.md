# A pull request commits only the files its dialog listed
status: accepted
basis: stated
governs: app/lib/pull-request.js, app/lib/sessions.js, app/renderer/pull-request.js
date: 2026-12-24

Source: specs/decisions.md, 2026-12-24, "A pull request commits only the files its dialog listed, and in a shared folder only the session's own".

Reason given: the user agreed to those. An agent may still be writing others.

Rejected option: none given in the source.

Follows from it: never `git add -A` or `git commit -a` without the path list. The commit uses `--only`, so what the user had staged stays out.
