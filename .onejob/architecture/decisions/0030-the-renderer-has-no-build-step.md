# The renderer is plain scripts with no build step
status: accepted
basis: observed
governs: poc/renderer/**, poc/package.json
date: 2026-12-28

Seen in the code: `index.html` loads each file with a `<script>` tag, files share globals, and libraries come straight from `node_modules`. CLAUDE.md and poc/README.md describe the UI as "plain scripts". No document says what was rejected.

Reason, confirmed by the owner on 2026-12-28: it keeps the proof of concept simple. It is not a lasting rule, so a build step may be added when there is a need.

Follows from it: load order matters, names are global across files, and there are no imports. G6 (installer) will have to ship those `node_modules` files or change this.
