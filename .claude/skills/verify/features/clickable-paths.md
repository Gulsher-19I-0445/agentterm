# Clickable paths

A path or URL printed in the terminal opens with `Ctrl+click`: unchanged code read-only at the line given, changed code as a diff, documents as a preview and URLs in the browser.

## Sub-features

- `paths-plain-click` does nothing without `Ctrl`.
- `paths-code` opens unchanged code at its line, and changed code as a diff (B2).
- `paths-preview` opens markdown and HTML as a preview.
- `paths-url` opens a web address in the user's browser.

## How to get to it (user POV)

- Hold `Ctrl` and click a path or URL in the terminal. The tooltip says `Ctrl+click to open`.

## Driving it with drive.js

Preconditions: baseline.

- **Start.** `drive session shell`, then `drive wait term '>$'`.
- **Change a file.** `drive type 'Set-Content src\new.js "const n = 1;"' --enter`, then `drive wait '#changeList' 'new.js'`.
- **Turn off follow mode.** `drive click '#outActions [data-act="follow"]'`, so that only clicks open tabs. Go back with `drive click .term-pane.active`.
- **Print paths.** `drive type 'cls; "src/app.js:2:1"; "docs\plan.md"; "page.html"; "https://example.com/x"; "src/new.js"' --enter`, then `drive wait term '^src/new\.js'`.
- **Plain click.** `drive click-term 'src/app.js:2'` says it is a link, but `drive read '#outTabs'` doesn't list `app.js`.
- **Unchanged code.** `drive click-term 'src/app.js:2' --ctrl`, then `drive wait '#outTabs' 'app.js\s+\(read-only\)'` and `drive wait '#fileHost' 'const two = 2;'`. In the screenshot from `drive evidence path-line`, line 2 is highlighted.
- **Changed code.** `drive click-term 'src/new.js' --ctrl`, then `drive wait '#breadcrumbs' 'new.js\s+Added'` and `drive wait '#diffHost' 'const n = 1;'`.
- **HTML.** `drive click-term 'page.html' --ctrl`, then `drive wait '#breadcrumbs' 'page.html'`. The text in the frame can't be read, so check the screenshot from `drive evidence path-html` for `Page`.
- **Markdown.** `drive click-term 'docs\plan.md' --ctrl`, then `drive wait '#mdBody' 'The Plan'`.
- **URL.** `drive click-term 'https://example.com/x' --ctrl`, then `grep 'OPENED https://example.com/x' "$RUN/evidence/app.log"`.

## Gotchas

- `click-term` clicks the last row that contains the text, because the first is usually the command that printed it. Clear the screen with `cls` first.
- `It is not a link` means the app offered no link within 2 seconds. Check that the file exists in the session's folder.
- The browser is stubbed. `OPENED` proves that the app asked for the URL, not that a browser showed it.
