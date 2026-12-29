runPart(async () => {
  const command = text => { press({ code: 'KeyP', key: 'P', shiftKey: true }); $('#pickInput').value = text; $('#pickInput').dispatchEvent(new Event('input')); press({ code: 'Enter', key: 'Enter', ctrlKey: false }); };
  const plan = async () => (await api.planHooks('claude')).plan;
  const shown = () => !$('#hooksBackdrop').hidden && $('#hooksDiff').textContent;
  command('hooks for claude');
  check('E2 the change is shown before it is made', await until(() => /AGENTTERM_HOOKS/.test(shown())) && /settings\.json/.test($('#hooksFile').textContent) && !(await plan()).installed, $('#hooksDialog').textContent);
  $('#hooksCancelBtn').click();
  check('E2 cancelling changes nothing', $('#hooksBackdrop').hidden && !(await plan()).installed);
  command('hooks for claude');
  await until(shown);
  $('#hooksApplyBtn').click();
  await until(() => $('#hooksBackdrop').hidden);
  check('E2 installing writes the hooks', (await plan()).installed, $('#hooksError').textContent);
  command('hooks for claude');
  check('E2 the same command offers to remove them', await until(() => $('#hooksApplyBtn').textContent === 'Remove' && shown()));
  $('#hooksApplyBtn').click();
  await until(() => $('#hooksBackdrop').hidden);
  check('E2 removing takes them out', !(await plan()).installed);
})
