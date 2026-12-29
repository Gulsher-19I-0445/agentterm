'use strict';
/* Comments on what an agent produced, and the one way they are sent back to it.
 * A comment is { rel, line, isOld, quote, text, sent }. `line` is null for text selected in a rendered document,
 * and counts in the version before the session when `isOld`. */

const comments = (() => {
  const PASTE_SETTLE_MS = 150; // an Enter right behind a paste is taken as part of it

  let selected = ''; // text selected in the markdown preview
  let diffSide = null; // the side of the diff that was used last: { editor, isOld }

  // The quote comes from a document nobody checked. A control character could end the paste early and be run.
  const clean = text => text.replace(/\r\n?/g, '\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, ' ').trim();

  const place = (name, c) => `${name}${c.line ? `:${c.line}` : ''}${c.isOld ? ' (old version)' : ''}`;

  function message(list) {
    const items = list.map((c, i) => [
      `${i + 1}. ${place(c.rel, c)}`,
      ...c.quote.split(/\n+/).filter(Boolean).map(line => `> ${line}`),
      c.text,
    ].join('\n'));
    return `Feedback on your work:\n\n${items.join('\n\n')}`;
  }

  const unsent = s => s.comments.filter(c => !c.sent);

  function add({ rel, line = null, isOld = false, quote }) {
    const s = active();
    const about = clean(quote);
    const label = `Comment on ${line ? place('line', { line, isOld }).replace(':', ' ') : `“${about.split('\n')[0].slice(0, 60)}”`}`;
    quickPick.open(typed => (clean(typed) ? [{
      title: `Add: ${typed.trim()}`,
      run: () => { s.comments.push({ rel, line, isOld, quote: about, text: clean(typed), sent: false }); render(); },
    }] : []), label);
  }

  const isDiffShown = () => Boolean(diffSide) && $('#diffHost').classList.contains('active');

  function addToLine({ editor, isOld }, line) {
    add({ rel: diffShowing, line, isOld, quote: editor.getModel().getLineContent(line) });
  }

  // On the text selected in the preview, or the diff line with the cursor.
  function addHere() {
    if (isDiffShown()) return addToLine(diffSide, diffSide.editor.getPosition().lineNumber);
    add({ rel: active().activeTab, quote: selected });
    setSelected('');
  }

  // A button beside the line under the mouse adds a comment to it.
  function watchDiff(diff) {
    for (const isOld of [true, false]) {
      const editor = isOld ? diff.getOriginalEditor() : diff.getModifiedEditor();
      const side = { editor, isOld };
      if (!isOld) diffSide = side;
      const button = editor.createDecorationsCollection();
      const { GUTTER_GLYPH_MARGIN, GUTTER_LINE_NUMBERS } = monaco.editor.MouseTargetType;
      editor.onDidFocusEditorText(() => { diffSide = side; });
      editor.onMouseMove(({ target: { position } }) => button.set(position ? [{
        range: new monaco.Range(position.lineNumber, 1, position.lineNumber, 1),
        options: { glyphMarginClassName: 'codicon codicon-comment add-comment', glyphMarginHoverMessage: { value: 'Comment on this line' } },
      }] : []));
      editor.onMouseLeave(() => button.clear());
      editor.onMouseUp(({ target }) => {
        if ([GUTTER_GLYPH_MARGIN, GUTTER_LINE_NUMBERS].includes(target.type) && target.position) addToLine(side, target.position.lineNumber);
      });
    }
  }

  // Typed into the terminal as one message, whatever program is running there.
  async function send() {
    const s = active();
    const list = unsent(s);
    const text = message(list);
    const isMultiline = s.term.modes.bracketedPasteMode;
    const risk = s.status === 'needs-you' ? 'The agent may be waiting for an answer, and this would be typed as the answer.'
      : s.info.agent.id === 'shell' || !isMultiline ? 'This terminal may be at a shell prompt, which would run the comments as a command.' : '';
    if (risk && !window.confirm(`${risk} Send anyway?`)) return;
    if (isMultiline) s.term.paste(text);
    else api.write(s.info.id, text.replace(/\s*\n\s*/g, ' '));
    for (const c of list) c.sent = true;
    render();
    await new Promise(resolve => setTimeout(resolve, PASTE_SETTLE_MS));
    api.write(s.info.id, '\r');
    focusTerminal();
  }

  function render() {
    const s = active();
    const list = s ? s.comments : [];
    const waiting = s ? unsent(s).length : 0;
    $('#comments').hidden = !list.length;
    $('#comments').innerHTML = list.length ? `<div class="sb-header"><span>COMMENTS</span>
        <button class="btn primary small" data-act="sendComments" ${waiting ? '' : 'disabled'}>${waiting ? `Send ${waiting} to ${esc(s.info.agent.name)}` : 'All sent'}</button></div>
      <div class="sb-body">${list.map((c, i) => `<div class="comment ${c.sent ? 'sent' : ''}" data-comment="${i}" title="${esc(c.rel)}">
        <div class="quote">${esc(place(baseName(c.rel), c))} · ${esc(c.quote.split('\n')[0])}</div>
        <div class="text">${esc(c.text)}</div>
        ${c.sent ? `<span class="tag">${icon('check')} Sent</span>` : ''}
        <button class="icon-btn small" data-comment-remove="${i}" title="Delete comment">${icon('close')}</button></div>`).join('')}</div>` : '';
  }

  function setSelected(text, box) {
    selected = text;
    const button = $('#commentBtn');
    button.hidden = !text;
    if (!text || !box) return;
    const host = $('#outBody').getBoundingClientRect();
    button.style.left = `${Math.max(4, Math.min(box.left - host.left, host.width - 110))}px`;
    button.style.top = `${Math.max(4, box.top - host.top - 30)}px`;
  }

  function wire() {
    document.addEventListener('selectionchange', () => {
      if (document.activeElement === $('#pickInput')) return; // the palette takes the selection away while it is open
      const selection = document.getSelection();
      const inPreview = selection.rangeCount && $('#mdBody').contains(selection.getRangeAt(0).commonAncestorContainer);
      const text = inPreview ? selection.toString().trim() : '';
      setSelected(text, text && selection.getRangeAt(0).getBoundingClientRect());
    });
    $('#commentBtn').addEventListener('mousedown', e => e.preventDefault()); // keeps the selection
    $('#comments').addEventListener('click', e => {
      const s = active();
      const remove = e.target.closest('[data-comment-remove]');
      if (remove) { s.comments.splice(Number(remove.dataset.commentRemove), 1); return render(); }
      const row = e.target.closest('[data-comment]');
      if (!row) return;
      const c = s.comments[row.dataset.comment];
      openOutput(c.rel, c.line ? 'diff' : 'preview', c.line, c.isOld);
    });
  }

  return { addHere, watchDiff, send, render, wire, message, canAdd: () => Boolean(selected) || isDiffShown(), canSend: s => Boolean(s) && unsent(s).length > 0 };
})();
