# Markdown preview

Markdown opens as a rendered document with tables, task lists, highlighted code, Mermaid diagrams, local images and an outline. Untrusted HTML stays inert.

## Sub-features

- `md-render` draws the document (B3).
- `md-outline` jumps to a heading, and can be hidden.
- `md-links` opens files in the app and web addresses in the browser.
- `md-safe` blocks scripts and remote images.
- `md-click` keeps the preview open when the user clicks its text.

## How to get to it (user POV)

- `Ctrl+click` a `.md` path in the terminal.
- Click a markdown file under `ARTIFACTS`, or let follow mode open one the agent writes.
- In a markdown diff, click `Open Preview`.

## Driving it with drive.js

Preconditions: baseline. The demo repo's `docs/plan.md` holds one of everything.

- **Open.** `drive session shell`, `drive wait term '>$'`, `drive type 'cls; "docs\plan.md"' --enter`, `drive wait term '^docs.plan\.md'`, `drive click-term 'docs\plan.md' --ctrl`, then `drive wait '#mdBody' 'The Plan'`.
- **Rendered, not raw.** `drive wait '#mdBody table' 'Step\s+Done'` and `drive wait '#mdBody' 'finished item'`. In the screenshot from `drive evidence md-before`, look for a diagram, coloured code and checkboxes.
- **Broken diagram.** `drive wait '#mdBody' 'Mermaid: .*line 2'` shows the reason instead of a blank space.
- **Remote images.** `drive wait '#mdBody' '\[image: remote\]'`. They are named, not loaded.
- **Outline.** `drive click '#mdOutline .outline-item' --text 'Second section'` scrolls to it. `drive click '#outActions [data-act="outline"]'` hides it, and `drive read '#mdOutline'` prints `(nothing visible)`.
- **File link.** `drive click '#mdBody a' --text 'the code'`, then `drive wait '#breadcrumbs' 'app.js'`.
- **Return by tab.** `drive click '#outTabs .tab' --text 'plan.md'`, then `drive wait '#mdBody' 'The Plan'`.
- **Web link.** `drive click '#mdBody a' --text 'site'`, then `grep 'OPENED https://example.com' "$RUN/evidence/app.log"`.
- **Click text.** `drive click '#mdBody p' --text 'Text.'`, then `drive wait '#outTabs' 'plan.md\s+\(preview\)' --timeout 2000`. The tab must still say `(preview)`. Save with `drive evidence md-after-click`.

## Gotchas

- The document is short, so the outline may not need to scroll. Judge from the screenshot.
