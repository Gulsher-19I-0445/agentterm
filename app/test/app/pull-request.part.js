runPart(async () => {
  const helper = await open(false);
  await prompt(helper);
  type(helper, 'git init -q --bare ..\\remote.git; git remote add origin (Resolve-Path ..\\remote.git).Path; git push -q origin main; "pushed"');
  await until(() => /^pushed/m.test(screen(helper)));
  let alerted = '';
  window.alert = text => { alerted = text; };
  runCommand('pullRequest');
  check('D3 a session on the main branch is told why not', await until(() => /works on main itself/.test(alerted)), alerted);

  const s = await open(true);
  await prompt(s);
  type(s, '$env:GIT_AUTHOR_NAME="t"; Set-Content made.txt x');
  await until(() => s.changes.length === 1);
  runCommand('pullRequest');
  check('D3 the dialog shows an editable title and description', await until(() => !$('#prBackdrop').hidden) && $('#prBase').value === 'main' && /made\.txt/.test($('#prBody').value) && /made\.txt/.test($('#prFiles').textContent), $('#prDialog').textContent);
  $('#prTitle').value = 'Add made.txt';
  $('#prCreateBtn').click();
  check('D3 it is created and shown in the sidebar', await until(() => s.pullRequest) && $('#prBackdrop').hidden && await until(() => /#7 · 1 failed, 1 passed/.test($('#sessionList .pull-request')?.textContent)), [$('#prError').textContent, $('#sessionList').textContent]);
  check('D3 the row names each check', /failed: build/.test($('#sessionList .pull-request').title), $('#sessionList .pull-request').title);
  $('#sessionList .pull-request').click();
  console.log('EXPECT-OPENED https://github.com/someone/something/pull/7');
  await sleep(300);
})
