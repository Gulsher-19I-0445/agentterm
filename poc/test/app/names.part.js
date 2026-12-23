runPart(async () => {
  const isolated = await open(true);
  check('A10 a session starts with its branch as name', isolated.info.branch.endsWith(isolated.info.name) && row(isolated).includes(isolated.info.name), isolated.info);
  const first = await open(false);
  const second = await open(false);
  check('A10 sessions on one branch are told apart', first.info.name === 'main' && second.info.name === 'main 2', [first.info.name, second.info.name]);
  await prompt(second);
  type(second, 'echo hello');
  await until(() => /^hello/m.test(screen(second)));
  check('A10 a shell command is not a prompt', second.info.name === 'main 2', second.info.name);

  const agent = await startSession({ agentId: 'custom', command: `node -e "process.stdin.on('data',()=>{});console.log('up')"`, folder: REPO, isolate: false, shellKind: 'powershell' });
  await until(() => /^up/m.test(screen(agent)));
  type(agent, '/model');
  type(agent, 'Fix the login bug in the session tracker, please');
  check('A10 the first prompt names it, shortened', await until(() => /Fix the login bug .*…/.test(row(agent))) && agent.info.name.length <= 40, row(agent));
  type(agent, 'Now something else');

  document.querySelector(`#sessionList [data-id="${agent.info.id}"]`).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  check('A10 double-click offers a rename', $('#pickInput').value === agent.info.name, $('#pickInput').value);
  $('#pickInput').value = 'Login <b>work</b>';
  $('#pickInput').dispatchEvent(new Event('input'));
  press({ code: 'Enter', key: 'Enter', ctrlKey: false });
  check('A10 and the name sticks', await until(() => row(agent).includes('Login <b>work</b>')), row(agent));
  type(agent, 'A later prompt');
  await sleep(500);
  check('A10 a later prompt does not change it', agent.info.name === 'Login <b>work</b>' && $('#termTabs').textContent.includes('Login <b>work</b>'), agent.info.name);
})
