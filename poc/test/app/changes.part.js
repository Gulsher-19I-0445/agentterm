runPart(async () => {
  const a = await open(false);
  await prompt(a);
  check('C1 earlier edits excluded', a.changes.length === 0, a.changes);
  type(a, 'Set-Content src\\new.js "const n = 1;"');
  check('C1 own edit listed', await until(() => a.changes.some(c => c.path === 'src/new.js' && c.status === 'A')), a.changes);
  check('A1 count updates', await until(() => /1 change\b/.test(row(a))), row(a));

  const b = await open(false);
  await prompt(b);
  await sleep(3500);
  type(b, 'Set-Content src\\theirs.js "x"');
  check('C1 other session\'s edit is listed for it', await until(() => b.changes.some(c => c.path === 'src/theirs.js')), b.changes);
  check('C1 and kept out of mine', await until(() => a.othersChanges.some(c => c.path === 'src/theirs.js')) && !a.changes.some(c => c.path === 'src/theirs.js'), [a.changes, a.othersChanges]);
  document.querySelector(`#sessionList [data-id="${a.info.id}"]`).click();
  await sleep(100);
  check('A1 click focuses the terminal', state.activeId === a.info.id && a.pane.contains(document.activeElement));
  check('C1 others are shown, not lost', $('#changeList').textContent.includes('Likely from other sessions (1)'), $('#changeList').textContent);

  const w = await open(true);
  await prompt(w);
  check('C1 worktree has its own branch', /^agent\/shell-/.test(w.info.branch), w.info);
  type(w, 'git checkout -q -b renamed; Set-Content only-here.txt x');
  check('C1 worktree edit stays there', await until(() => w.changes.some(c => c.path === 'only-here.txt')) && ![...a.changes, ...a.othersChanges].some(c => c.path === 'only-here.txt'), [w.changes, a.changes]);
  check('A1 branch follows a checkout', await until(() => /renamed/.test(row(w))), row(w));

  type(w, 'exit');
  check('A1 clean exit is Exited', await until(() => /Exited/.test(row(w))), row(w));
})
