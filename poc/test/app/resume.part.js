runPart(async () => {
  const list = () => $('#sessionList').textContent.replace(/\s+/g, ' ');
  const agent = await startSession({ agentId: 'claude', command: `node "${FAKE_AGENT}" claude talk`, folder: REPO, isolate: false, shellKind: 'powershell' });
  await api.renameSession(agent.info.id, 'Login work');
  await until(() => agent.plans.length);
  await sleep(1200); // one more check of the agent's files
  await closeSession(agent.info.id);
  check('A6 a closed session is listed as previous', await until(() => /Previous \(1\).*Login work.*Claude Code/.test(list())), list());
  const previousRow = () => document.querySelector('#sessionList [data-act^="resume:"]');
  previousRow().click();
  previousRow()?.click();
  check('A6 a click resumes its conversation', await until(() => active() && /resumed-talk/.test(screen(active())), 15000), active() && screen(active()));
  check('A6 once, under the same name', state.sessions.size === 1 && active().info.name === 'Login work' && !/Previous/.test(list()), list());
  await closeSession(state.activeId);
  await until(previousRow);
  document.querySelector('#sessionList [data-act^="forget:"]').click();
  check('A6 it can be removed from the list', await until(() => !/Previous/.test(list())), list());
})
