# app/lib does not import Electron
status: accepted
basis: stated
governs: app/lib/**, app/main.js
date: 2026-12-22

Source: CLAUDE.md, Repository layout: "app/lib/: sessions, status, change tracking, shells, paths and links. No Electron imports".

Rejected option: not given. Reason, confirmed by the owner on 2026-12-28: `npm test` and the session-lifetime replay can run the real `Sessions` in plain Node, which they do today.

Follows from it: `main.js` passes in the data folder, the `send` function and the PTY host.
