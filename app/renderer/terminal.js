'use strict';
/* Terminal behaviour on top of xterm.js: Windows Terminal's copy and paste, and Ctrl+click links. */

const terminalInput = (() => {
  function copySelection(term) {
    navigator.clipboard.writeText(term.getSelection());
    term.clearSelection();
  }

  async function paste(term) {
    const text = await navigator.clipboard.readText();
    const lines = text.trimEnd().split(/\r\n|\r|\n/);
    if (lines.length === 1) return term.paste(lines[0]);
    // Without bracketed paste a shell runs each line as it arrives.
    if (!term.modes.bracketedPasteMode && !window.confirm(`Paste ${lines.length} lines? The shell may run each one immediately.`)) return;
    term.paste(text);
  }

  // Returns true when the key was a copy or paste command.
  function clipboardKey(term, e) {
    const ctrl = e.ctrlKey && !e.altKey;
    const copy = (ctrl && e.code === 'KeyC' && (e.shiftKey || term.hasSelection())) || (ctrl && !e.shiftKey && e.code === 'Insert');
    if (copy) { if (term.hasSelection()) copySelection(term); return true; }
    if ((ctrl && e.code === 'KeyV') || (e.shiftKey && !e.ctrlKey && !e.altKey && e.code === 'Insert')) { paste(term); return true; }
    return false;
  }

  function attachClipboard(term, pane) {
    term.attachCustomKeyEventHandler(e => {
      if (e.type !== 'keydown' || !clipboardKey(term, e)) return true;
      e.preventDefault();
      return false;
    });
    pane.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (term.hasSelection()) copySelection(term); else paste(term);
    });
  }

  const MAX_ROWS = 10; // looked at on each side of the hovered row

  // One logical line may wrap over several rows. `cells` maps each character back to its position.
  function logicalLine(term, row) {
    const buffer = term.buffer.active;
    let first = row;
    while (first > 0 && row - first < MAX_ROWS && buffer.getLine(first)?.isWrapped) first--;
    let text = '';
    const cells = [];
    for (let y = first; y === first || (y - row <= MAX_ROWS && buffer.getLine(y)?.isWrapped); y++) {
      const line = buffer.getLine(y);
      if (!line) break;
      for (let x = 0; x < line.length; x++) {
        const cell = line.getCell(x);
        if (cell.getWidth() === 0) continue; // second half of a wide character
        const chars = cell.getChars() || ' ';
        for (let i = 0; i < chars.length; i++) cells.push({ x: x + 1, y: y + 1 });
        text += chars;
      }
    }
    return { text: text.trimEnd(), cells };
  }

  function attachLinks(term, pane, { findLinks, open, openUri }) {
    const hover = () => { pane.title = 'Ctrl+click to open'; };
    const leave = () => { pane.title = ''; };
    term.options.linkHandler = { allowNonHttpProtocols: true, activate: (e, uri) => { if (e.ctrlKey || e.metaKey) openUri(uri); }, hover, leave };
    term.registerLinkProvider({
      async provideLinks(y, callback) {
        const { text, cells } = logicalLine(term, y - 1);
        if (!text) return callback(undefined);
        const links = await findLinks(text);
        callback(links.map(link => ({
          range: { start: cells[link.start], end: cells[link.end - 1] },
          text: text.slice(link.start, link.end),
          activate: e => { if (e.ctrlKey || e.metaKey) open(link); },
          hover, leave,
        })));
      },
    });
  }

  return { attachClipboard, attachLinks, logicalLine };
})();
