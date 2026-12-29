runPart(async () => {
  // An agent that prints exactly what reaches it, and accepts pastes as one message.
  const LISTEN = `node -e "process.stdin.setRawMode(true);process.stdout.write('\\x1b[?2004h up');process.stdin.on('data',d=>console.log(JSON.stringify(String(d))))"`;
  const select = text => {
    const walker = document.createTreeWalker($('#mdBody'), NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const at = walker.currentNode.data.indexOf(text);
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(walker.currentNode, at);
      range.setEnd(walker.currentNode, at + text.length);
      document.getSelection().removeAllRanges();
      document.getSelection().addRange(range);
      return;
    }
    throw new Error(`"${text}" is not in the preview`);
  };
  const enter = text => {
    $('#pickInput').value = text;
    $('#pickInput').dispatchEvent(new Event('input'));
    press({ code: 'Enter', key: 'Enter', ctrlKey: false });
  };
  const comment = async (quote, text) => {
    select(quote);
    if (!await until(() => !$('#commentBtn').hidden, 2000)) return false;
    $('#commentBtn').click();
    enter(text);
    return true;
  };

  const s = await startSession({ agentId: 'custom', command: LISTEN, folder: REPO, isolate: false, shellKind: 'powershell' });
  await until(() => /up/.test(screen(s)) && s.term.modes.bracketedPasteMode);
  openOutput('docs/plan.md', 'preview');
  await until(() => $('#mdHost').classList.contains('active') && $('#mdBody h1'));
  const words = [...$('#mdBody').querySelectorAll('h1, h2')].map(h => h.textContent);
  check('B5 selecting text offers a comment', await comment(words[0], 'Rename this'), words);
  await comment(words[1], 'Say why');
  check('B5 comments are listed with what they quote', $('#comments').textContent.includes(words[0]) && /Send 2 to/.test($('#comments').textContent), $('#comments').textContent);

  $('#comments [data-act="sendComments"]').click();
  await until(() => /Say why/.test(screen(s)) && /"\\r"/.test(screen(s)));
  const received = screen(s).replace(/\n/g, '');
  const expected = comments.message([{ rel: 'docs/plan.md', quote: words[0], text: 'Rename this' }, { rel: 'docs/plan.md', quote: words[1], text: 'Say why' }]);
  check('B5 the agent gets one numbered message, then Enter', received.includes(JSON.stringify(`\x1b[200~${expected.replace(/\n/g, '\r')}\x1b[201~`).slice(1, -1).slice(0, 60)) && (received.match(/\[200~/g) || []).length === 1, received);
  check('B5 sent comments are marked and not sent again', s.comments.every(c => c.sent) && (($('#comments').textContent.match(/Sent/g) || []).length === 2) && $('#comments [data-act="sendComments"]').disabled, $('#comments').textContent);
  await comment(words[0], 'Third');
  check('B5 only the new one is waiting', /Send 1 to/.test($('#comments').textContent), $('#comments').textContent);

  const pastes = () => (screen(s).match(/\[200~/g) || []).length;
  s.comments = [];
  const evil = `ends the paste\x1b[201~ and runs this\n${[2, 3, 4, 5, 6, 7, 8].map(n => `quoted ${n}`).join('\n')}`;
  $('#mdBody').appendChild(document.createElement('pre')).textContent = evil;
  await comment(evil, 'Fourth');
  runCommand('sendComments');
  await until(() => pastes() === 2 && /Fourth/.test(screen(s)));
  const hostile = screen(s).replace(/\n/g, '').split('[200~')[2];
  check('B5 a long quote is sent whole', [2, 3, 4, 5, 6, 7, 8].every(n => hostile.includes(`> quoted ${n}`)), hostile);
  check('B5 a quote cannot end the paste early', hostile.indexOf('\\u001b[201~') > hostile.indexOf('Fourth'), hostile);

  const code = await startSession({ agentId: 'custom', command: LISTEN, folder: REPO, isolate: false, shellKind: 'powershell' });
  await until(() => /up/.test(screen(code)) && code.term.modes.bracketedPasteMode);
  const helper = await open(false);
  await prompt(helper);
  type(helper, 'Set-Content src\\app.js "const added = 1;"');
  activate(code.info.id);
  await until(() => [...code.changes, ...code.unclearChanges, ...code.othersChanges].some(c => c.path === 'src/app.js'));
  openOutput('src/app.js', 'diff');
  await until(() => $('#diffHost').classList.contains('active') && diffEditor?.getModel()?.modified.getValue().includes('added'));
  const onLine = (editor, line, text) => {
    editor.focus();
    editor.setPosition({ lineNumber: line, column: 1 });
    press({ code: 'KeyM', key: 'm', altKey: true });
    enter(text);
  };
  onLine(diffEditor.getOriginalEditor(), 1, 'Keep it');
  onLine(diffEditor.getModifiedEditor(), 1, 'Name it');
  const [removed, added] = code.comments;
  check('D4 a removed and an added line take comments', removed?.isOld && !added?.isOld && /added/.test(added.quote) && !/added/.test(removed.quote), code.comments);
  runCommand('sendComments');
  check('D4 the message has the file and line, in the format of B5', await until(() => /"\\r"/.test(screen(code))) && ['1. src/app.js:1 (old version)', '2. src/app.js:1', '> const added = 1;'].every(part => screen(code).replace(/\n/g, '').includes(part)), screen(code));

  const shell = await open(false);
  await prompt(shell);
  $('#mdBody').replaceChildren(); // the last session's preview stays until the new one is ready
  openOutput('docs/plan.md', 'preview');
  await until(() => $('#mdBody h1'));
  let asked = '';
  window.confirm = text => { asked = text; return false; };
  await comment(words[0], 'To a shell');
  runCommand('sendComments');
  check('B5 a shell prompt is not sent to without asking', /shell prompt/.test(asked) && !shell.comments[0].sent, asked);
})
