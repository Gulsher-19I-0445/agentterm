# HTML rendered from documents is sanitized with DOMPurify
status: accepted
basis: stated
governs: app/renderer/**
date: 2026-12-22

Source: CLAUDE.md, Things to watch for: "agent output and markdown are untrusted. Keep sanitizing rendered HTML with DOMPurify."

Reason given: the content is untrusted. Rejected option: none given in the source.

Follows from it: `markdown.js` sanitizes into an inert document, then checks every image URL. `ALLOW_DATA_ATTR` is off because the app's own click handling runs on data attributes. Other text goes through `esc()`.

HTML files are not sanitized. They open in an iframe with `sandbox="allow-scripts"`, which app/README.md lists under known limits for its network access. The owner confirmed on 2026-12-28 that this is a deliberate exception. Blocking their network access is proposed in specs/improvements.md, 4.
