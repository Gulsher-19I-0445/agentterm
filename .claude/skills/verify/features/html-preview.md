# HTML preview

An HTML file opens as a page and runs its scripts. It cannot reach the network until the user allows it for that page.

## Sub-features

- `html-blocked` keeps a page off the network.
- `html-allow` allows it for one page, until its tab is closed or the user blocks it again.

## How to get to it (user POV)

- Click an HTML file in Changes or Artifacts, or `Ctrl+click` its path in the terminal.
- Click `Allow Network` or `Block Network` in the output toolbar, or run `Allow Network Access for This Page` or `Block Network Access for This Page` from the palette.

## Driving it with drive.js

Preconditions: baseline, a shell session, and a `report.html` in the demo repo that fetches `https://example.com` with `mode: 'no-cors'` and shows the result.

- **Blocked.** `drive type 'cls; "report.html"' --enter`, `drive click-term 'report.html' --ctrl`, then `drive wait '#outActions' 'Allow Network'`. The screenshot shows that the fetch failed.
- **Allow.** `drive click '#outActions [data-act="allowNetwork"]'`, then `drive wait '#outActions' 'Block Network'`. The screenshot shows that it loaded.
- **Block again.** `drive press Ctrl+Shift+P`, `drive type 'network access'`, `drive press Enter`, then `drive wait '#outActions' 'Allow Network'`.

## Gotchas

- The text in the frame can't be read, so check the screenshots.
- `test:app` (html-preview part) tries every way out against listeners on this computer, including WebRTC. It does not check DNS lookups.
