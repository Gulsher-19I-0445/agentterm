runPart(async () => {
  const shown = () => [...state.sessions.values()].filter(s => s.pane.offsetWidth > 0);
  const box = s => s.pane.getBoundingClientRect();
  // What the program in the pane believes its size is, which is what the PTY was told.
  const agrees = async s => {
    type(s, 'cls; "size $($Host.UI.RawUI.WindowSize.Width)x$($Host.UI.RawUI.WindowSize.Height)."');
    return until(() => screen(s).includes(`size ${s.term.cols}x${s.term.rows}.`), 4000);
  };
  const allAgree = async name => {
    const results = await Promise.all(shown().map(agrees));
    check(`A4 ${name}: each PTY has its pane's size`, results.every(Boolean), shown().map(s => [s.term.cols, s.term.rows, screen(s).trim()]));
  };
  const [a, b, c] = [await open(false), await open(false), await open(false)];
  await Promise.all([a, b, c].map(prompt));
  const wide = c.term.cols;

  runCommand('columns');
  check('A4 side by side shows two', await until(() => shown().length === 2 && shown().includes(c) && c.term.cols < wide) && box(shown()[0]).top === box(shown()[1]).top, shown().length);
  await allAgree('columns');
  runCommand('rows');
  check('A4 top and bottom shows two', await until(() => c.term.cols === wide) && box(shown()[0]).left === box(shown()[1]).left);
  await allAgree('rows');
  runCommand('grid');
  check('A4 the grid shows three sessions and an empty pane', await until(() => shown().length === 3 && c.term.cols < wide) && document.querySelectorAll('.pane-empty').length === 1);
  const d = await open(false);
  check('A4 a new session takes the empty pane', shown().length === 4 && !document.querySelector('.pane-empty'));
  await prompt(d);
  await allAgree('grid');
  const small = [a.term.cols, a.term.rows];

  a.pane.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  check('A4 clicking a pane makes its session active', await until(() => state.activeId === a.info.id && a.pane.contains(document.activeElement)));
  press({ code: 'Enter', key: 'Enter', shiftKey: true });
  check('A4 one key maximizes the pane', await until(() => shown().length === 1 && shown()[0] === a && a.term.cols === wide), [shown().length, a.term.cols]);
  await allAgree('maximized');
  press({ code: 'Enter', key: 'Enter', shiftKey: true });
  check('A4 and restores it', await until(() => shown().length === 4 && a.term.cols === small[0] && a.term.rows === small[1]), [a.term.cols, a.term.rows]);
  await allAgree('restored');

  runCommand('columns');
  await closeSession(a.info.id);
  check('A4 a closed pane is given to a hidden session', shown().length === 2 && state.order.length === 3);
})
