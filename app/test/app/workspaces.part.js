runPart(async () => {
  const OTHER = `${REPO.slice(0, REPO.lastIndexOf('\\'))}\\other`;
  const groups = () => [...document.querySelectorAll('#sessionList .row')].map(el => el.dataset.id || el.querySelector('.label').textContent);
  const shown = () => [...state.sessions.values()].filter(s => s.pane.offsetWidth > 0);
  const goTo = name => [...document.querySelectorAll('#sessionList .project')].find(el => el.textContent.trim() === name).click();

  const a = await open(false);
  await prompt(a);
  type(a, `mkdir "${OTHER}"; "done"`);
  await until(() => /^done/m.test(screen(a)));
  const other = await startSession({ agentId: 'shell', command: '', folder: OTHER, isolate: false, shellKind: 'powershell' });
  activate(a.info.id);
  const [b, tree] = [await open(false), await open(true)];
  check('A7 sessions are grouped, a worktree under its repo', JSON.stringify(groups()) === JSON.stringify(['demo repo', a.info.id, b.info.id, tree.info.id, 'other', other.info.id]), groups());

  runCommand('columns');
  activate(b.info.id);
  openOutput('docs/plan.md', 'preview');
  openOutput('src/app.js', 'file');
  await until(() => $('#fileHost').classList.contains('active'));
  const before = shown().map(s => s.info.id);

  goTo('other');
  check('A7 another project has its own layout, tabs and outputs', await until(() => state.activeId === other.info.id) && shown().length === 1 && document.querySelectorAll('#termTabs .tab').length === 1 && !$('#outTabs .tab'), [shown().length, $('#outTabs').textContent]);
  runCommand('grid');
  goTo('demo repo');
  check('A7 switching back restores the panes and the active session', await until(() => state.activeId === b.info.id) && JSON.stringify(shown().map(s => s.info.id)) === JSON.stringify(before), [before, shown().length]);
  check('A7 and the open outputs', await until(() => $('#fileHost').classList.contains('active') && $('#outTabs').children.length === 2 && $('#outTabs .active').textContent.includes('app.js')), $('#outTabs').textContent);
  goTo('other');
  check('A7 the other project kept its grid', await until(() => document.querySelectorAll('.pane-empty').length === 3));

  await closeSession(a.info.id); // in the project that is not shown
  check('A7 closing a session elsewhere changes nothing here', state.activeId === other.info.id && shown().length === 1);
  await closeSession(other.info.id);
  check('A7 closing a project\'s last session goes to another project', [b, tree].some(s => s.info.id === state.activeId) && shown().length === 2 && !groups().includes('other'), groups());
})
