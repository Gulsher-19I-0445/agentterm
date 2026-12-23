runPart(async () => {
  const press = (init, target = document.activeElement) => target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ctrlKey: true, ...init }));
  const inTerminal = () => document.activeElement === active()?.term.textarea;
  const pick = async text => { press({ code: 'KeyP', key: 'P', shiftKey: true }); $('#pickInput').value = text; $('#pickInput').dispatchEvent(new Event('input')); await sleep(0); };
  const enter = () => press({ code: 'Enter', key: 'Enter', ctrlKey: false });

  const a = await open(false);
  await prompt(a);
  const b = await open(false);
  await prompt(b);
  await until(inTerminal);
  press({ code: 'Digit1', key: '1' });
  check('A9 Ctrl+1 goes to the first session from the terminal', state.activeId === a.info.id && await until(inTerminal));
  press({ code: 'PageDown', key: 'PageDown' });
  check('A9 Ctrl+PageDown goes to the next', state.activeId === b.info.id && await until(inTerminal));

  type(b, "Set-Content notes.md '# Notes'");
  await until(() => b.activeTab === 'notes.md');
  // Buttons inside the dialog belong to it, and a close button names one session or tab.
  const buttons = () => [...document.querySelectorAll('button')].filter(el => !el.closest('#modalBackdrop'));
  const known = el => el.dataset.close || el.dataset.closeOut || COMMANDS.some(c => c.id === el.dataset.act);
  const preview = buttons();
  runCommand('diff');
  const all = [...preview, ...buttons()];
  check('A9 every button action is a command', all.length > 20 && all.every(known), all.filter(el => !known(el)).map(el => el.outerHTML));
  check('A9 the palette offers what the buttons do', [...document.querySelectorAll('button[data-act]')].every(el => availableCommands().some(c => c.id === el.dataset.act)));

  await until(inTerminal);
  await pick('sidebar');
  check('A9 the palette opens from the terminal and filters', $('#pickList .selected')?.textContent.includes('Toggle Sidebar'), $('#pickList').textContent);
  enter();
  check('A9 a command runs and the terminal gets focus back', document.body.classList.contains('no-sidebar') && $('#quickPick').hidden && inTerminal());
  await pick('no such command');
  press({ code: 'Escape', key: 'Escape', ctrlKey: false });
  check('A9 Escape closes the palette', $('#quickPick').hidden && inTerminal());

  await pick('close session');
  enter();
  check('A9 closing from the palette closes the active session', await until(() => !state.sessions.has(b.info.id) && state.activeId === a.info.id));
})
