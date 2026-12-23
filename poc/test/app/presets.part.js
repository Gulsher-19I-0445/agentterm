runPart(async () => {
  const command = text => { press({ code: 'KeyP', key: 'P', shiftKey: true }); $('#pickInput').value = text; $('#pickInput').dispatchEvent(new Event('input')); press({ code: 'Enter', key: 'Enter', ctrlKey: false }); };
  const fill = values => { for (const [id, value] of Object.entries(values)) $(id).value = value; };
  const save = async () => { $('#startBtn').click(); await until(() => $('#modalBackdrop').hidden || !$('#dialogError').hidden, 3000); };

  command('new preset');
  check('A8 a new preset can use each shell', state.shells.every(s => [...$('#shellInput').options].some(o => o.value === s.kind)) && $('#dialogTitle').textContent === 'New Preset', $('#shellInput').innerHTML);
  document.querySelector('#agentPicker [data-agent="shell"]').click();
  fill({ '#presetNameInput': 'Bash here', '#commandInput': 'echo "from-$((40+2))-$BASH"', '#shellInput': 'gitbash', '#folderInput': REPO });
  $('#isolateInput').checked = false;
  await save();
  check('A8 it is listed on the welcome page', $('#welcome').textContent.includes('Bash here'), $('#dialogError').textContent);

  press({ code: 'KeyP', key: 'P', shiftKey: true });
  press({ code: 'Digit1', key: '1', ctrlKey: false });
  check('A8 two keystrokes launch it', await until(() => active()), state.presets);
  const ses = active();
  check('A8 in its shell, with its command and folder', await until(() => /from-42-.*bash/.test(screen(ses))) && ses.info.shell.kind === 'gitbash' && !ses.info.worktree, screen(ses));

  command('edit preset');
  check('A8 editing starts from the saved answers', $('#shellInput').value === 'gitbash' && $('#folderInput').value === REPO && !$('#isolateInput').checked, $('#shellInput').value);
  fill({ '#presetNameInput': 'Gone', '#shellInput': 'powershell' });
  await save();
  check('A8 the edit replaces the preset', state.presets.length === 1 && state.presets[0].name === 'Gone' && state.presets[0].shell === 'powershell', state.presets);

  await api.savePreset({ ...state.presets[0], shell: 'no-such-shell' }, 'Gone');
  await loadPresets();
  command('launch preset: gone');
  check('A8 a missing shell is explained, not replaced', await until(() => /no-such-shell/.test($('#dialogError').textContent)) && state.sessions.size === 1, $('#dialogError').textContent);
  closeDialog();

  window.confirm = () => true;
  command('delete preset');
  check('A8 a preset can be deleted', await until(() => !state.presets.length));
})
