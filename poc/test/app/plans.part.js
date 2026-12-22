runPart(async () => {
  const run = (agentId, args) => startSession({ agentId, command: `node "${FAKE_AGENT}" ${args}`, folder: REPO, isolate: false, shellKind: 'powershell' });
  const tab = (s, end) => s.openTabs.find(t => t.rel.endsWith(end));
  const heading = () => $('#mdHost').classList.contains('active') && $('#mdBody h1')?.textContent;

  const claude = await run('claude', 'claude one');
  check('B1 Claude plan opens in Outputs', await until(() => heading() === 'Plan one', 15000), claude.openTabs);
  check('B1 plan is listed and labelled', /one\.md[^]*Plan/.test($('#artifactList').textContent) && /Plan$/.test($('#breadcrumbs').textContent), $('#breadcrumbs').textContent);

  state.follow = false;
  const copilot = await run('copilot', 'copilot two');
  check('B1 Copilot plan.md and files/ get tabs', await until(() => tab(copilot, 'plan.md') && tab(copilot, 'design.md'), 15000), copilot.openTabs);
  check('B1 plan shows without follow mode', await until(() => heading() === 'Plan two'), copilot.activeTab);
  check('B1 each session has only its own', claude.openTabs.length === 1 && copilot.openTabs.length === 2, [claude.openTabs, copilot.openTabs]);

  const shell = await open(false);
  await prompt(shell);
  const edit = text => type(shell, `Set-Content -LiteralPath '${tab(copilot, 'plan.md').rel}' '# ${text}'`);
  activate(copilot.info.id);
  edit('Edited');
  let ms = await until(() => heading() === 'Edited');
  check('B1 edit refreshes the open preview', ms && ms < 3000, ms);

  activate(claude.info.id);
  await until(() => heading() === 'Plan one');
  edit('Edited in the background');
  await sleep(2500);
  check('B1 a background plan does not take over', heading() === 'Plan one', heading());
  activate(copilot.info.id);
  check('B1 and is current when you switch to it', await until(() => heading() === 'Edited in the background'), heading());

  document.querySelector(`#outTabs [data-close-out$="design.md"]`).click();
  edit('Edited again');
  await until(() => heading() === 'Edited again');
  check('B1 a closed tab stays closed', !tab(copilot, 'design.md'), copilot.openTabs);
  [...document.querySelectorAll('#artifactList .row')].find(r => r.dataset.rel.endsWith('design.md')).click();
  check('B1 and reopens from the sidebar', await until(() => heading() === 'Design'), heading());
})
