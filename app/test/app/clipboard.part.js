runPart(async () => {
  const a = await open(false);
  await prompt(a);
  type(a, 'cls; "src/app.js:2:1"');
  await until(() => /^src\/app\.js/m.test(screen(a)));
  // ---- clipboard ----
  const key = (code, mods) => a.term.textarea.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, ...mods }));
  a.term.selectAll();
  key('KeyC', { ctrlKey: true, key: 'c', keyCode: 67 });
  check('G1 Ctrl+C copies a selection and clears it', clipboard.includes('src/app.js:2:1') && !a.term.hasSelection(), clipboard);
  clipboard = 'echo pasted-one   ';
  key('KeyV', { ctrlKey: true, key: 'v', keyCode: 86 });
  check('G1 Ctrl+V pastes without trailing space', await until(() => screen(a).includes('echo pasted-one')));
  clipboard = '-two';
  a.pane.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  check('G1 right-click pastes', await until(() => screen(a).includes('echo pasted-one-two')), screen(a));
  key('KeyC', { ctrlKey: true, key: 'c', keyCode: 67 });
  check('G1 Ctrl+C with no selection interrupts', await until(() => /pasted-one-two\^C/.test(screen(a)) || /PS .*> *$/m.test(screen(a).trimEnd().split('\n').pop())), screen(a));
  let asked = 0; const confirm = window.confirm; window.confirm = () => { asked++; return false; };
  a.term.write('\x1b[?2004l'); await sleep(50);
  clipboard = 'echo A\necho B'; key('KeyV', { ctrlKey: true, key: 'v', keyCode: 86 }); await sleep(300);
  window.confirm = confirm;
  check('G1 multi-line paste asks first', asked === 1 && !screen(a).includes('echo A'), asked);
})
