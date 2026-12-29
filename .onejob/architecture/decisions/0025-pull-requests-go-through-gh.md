# Pull requests go through gh, with text made from the session
status: accepted
basis: stated
governs: app/lib/pull-request.js, app/renderer/pull-request.js
date: 2026-12-24

Source: specs/decisions.md, 2026-12-24, "Pull requests go through `gh`, and the title and description are made from the session's name, commits and files".

Rejected: asking an agent to write the text. Without one it costs nothing and cannot fail. `gh` already holds the user's login.

Follows from it: the app stores no GitHub credentials, and supports only GitHub and a remote named `origin`.
