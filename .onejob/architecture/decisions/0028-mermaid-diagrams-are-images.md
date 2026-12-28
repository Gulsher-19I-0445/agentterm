# Mermaid diagrams are shown as images
status: accepted
basis: stated
governs: poc/renderer/markdown.js
date: 2026-12-22

Source: specs/decisions.md, 2026-12-22, "Mermaid diagrams are shown as `<img>`".

Reason given: an SVG in an image cannot run scripts or load anything.

Rejected option: not named. Putting the SVG in the page would lose that protection.

Follows from it: links and interaction inside a diagram do not work.
