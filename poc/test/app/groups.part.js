runPart(async () => {
  const typeInPick = text => { $('#pickInput').value = text; $('#pickInput').dispatchEvent(new Event('input')); };
  const enter = () => press({ code: 'Enter', key: 'Enter', ctrlKey: false });
  const command = text => { press({ code: 'KeyP', key: 'P', shiftKey: true }); typeInPick(text); enter(); };
  const answer = text => { typeInPick(text); enter(); };
  // The sidebar as text: a group's name, then its sessions indented.
  const sidebar = () => [...document.querySelectorAll('#sessionList .group, #sessionList [data-id]')]
    .map(el => (el.dataset.id ? `${el.closest('.grouped') ? '  ' : ''}${state.sessions.get(el.dataset.id).info.name}` : el.querySelector('.label').textContent)).join('\n');
  const shows = text => until(() => sidebar() === text, 5000);
  const groupRow = name => [...document.querySelectorAll('#sessionList .group')].find(el => el.textContent.includes(name));
  const button = (el, act) => el.querySelector(`[data-act^="${act}:"]`).click();
  const sessionRowOf = s => document.querySelector(`#sessionList [data-id="${s.info.id}"]`);

  const builder = await open(true);
  const worktree = builder.info.worktree;
  const reviewer = await startSession({ agentId: 'shell', command: '', folder: worktree, isolate: false, shellKind: 'powershell' });
  const other = await open(false);
  for (const [s, name] of [[builder, 'builder'], [reviewer, 'reviewer'], [other, 'other']]) await api.renameSession(s.info.id, name);
  await until(() => other.info.name === 'other');
  check('A12 a session in another one\'s worktree is listed under its repo', document.querySelectorAll('#sessionList .project').length === 1 && reviewer.info.project === REPO, $('#sessionList').textContent);

  button(document.querySelector('#sessionList .project'), 'newGroup');
  answer('Build <1>');
  check('A12 a group can be created with a button', await shows('builder\nreviewer\nother\nBuild <1> (0)'), sidebar());
  button(sessionRowOf(builder), 'move');
  answer('build');
  check('A12 a session can be moved into a group', await shows('reviewer\nother\nBuild <1> (1)\n  builder'), sidebar());
  command('move session group: reviewer');
  answer('Review');
  check('A12 and into a new one, from the palette', await shows('other\nBuild <1> (1)\n  builder\nReview (1)\n  reviewer'), sidebar());
  command('move session group: reviewer');
  answer('build');
  check('A12 between groups', await shows('other\nBuild <1> (2)\n  builder\n  reviewer\nReview (0)'), sidebar());
  command('move session group: builder');
  typeInPick('Build');
  check('A12 typing part of a group\'s name offers a new group, not to leave it', $('#pickList').textContent.trim() === 'New group "Build"', $('#pickList').textContent);
  answer('take out');
  check('A12 and out of them', await shows('other\nbuilder\nBuild <1> (1)\n  reviewer\nReview (0)'), sidebar());
  command('move session group: builder');
  answer('build');
  command('rename group: build');
  check('A12 renaming starts from the name', $('#pickInput').value === 'Build <1>', $('#pickInput').value);
  answer('Login');
  check('A12 a group can be renamed', await shows('other\nLogin (2)\n  builder\n  reviewer\nReview (0)'), sidebar());

  await prompt(builder);
  await prompt(reviewer);
  await sleep(3500); // a file written while the builder still counts as active is in neither one's list
  type(reviewer, '"x" > new.txt');
  const branch = builder.info.branch;
  check('A12 an expanded group shows status, branch and change count', await until(() => new RegExp(`builder Idle ${branch} · \\d change`).test(row(builder)) && row(reviewer).includes(`reviewer Idle ${branch} · 1 change`)), [row(builder), row(reviewer)]);
  activate(other.info.id);
  sessionRowOf(reviewer).click();
  check('A12 a click focuses the session\'s terminal', await until(() => state.activeId === reviewer.info.id && inTerminal() && reviewer.pane.offsetWidth > 0), state.activeId);

  type(reviewer, '$x = Read-Host "Overwrite? [y/n]"');
  await until(() => reviewer.status === 'needs-you');
  groupRow('Login').click();
  check('A12 a collapsed group counts its sessions by state', await until(() => /Login \(2\) *1 Needs you · 1 Idle/.test(groupRow('Login').textContent.replace(/\s+/g, ' ')) && !sessionRowOf(reviewer)), groupRow('Login').textContent);
  type(reviewer, 'y');
  check('A12 and keeps the counts up to date', await until(() => /2 Idle/.test(groupRow('Login').textContent)), groupRow('Login').textContent);
  command('expand group: login');
  check('A12 the palette expands it', await until(() => sessionRowOf(reviewer)), sidebar());

  await closeSession(reviewer.info.id);
  const previousRow = () => document.querySelector('#sessionList [data-act^="resume:"]');
  check('A12 a closed session says which group it was in', await until(() => /reviewer.*Login/.test(previousRow()?.textContent.replace(/\s+/g, ' '))), previousRow()?.textContent);
  previousRow().click();
  check('A12 a resumed session returns to its group', await shows('other\nLogin (2)\n  builder\n  reviewer\nReview (0)'), sidebar());

  button(groupRow('Login'), 'removeGroup');
  command('remove group: review');
  check('A12 removing a group keeps its sessions', await until(() => !groupRow('Login') && !groupRow('Review')) && state.sessions.size === 3, sidebar());
  type(builder, '"still-$(40+2)"');
  check('A12 running', await until(() => /^still-42/m.test(screen(builder))), screen(builder));

  command('move session group: other');
  answer('Alone');
  await until(() => groupRow('Alone'));
  await closeSession(other.info.id);
  check('A12 a group ends with its last session', await until(() => !groupRow('Alone')) && state.sessions.size === 2, sidebar());
})
