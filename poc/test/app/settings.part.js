runPart(async () => {
  const offers = id => availableCommands().some(c => c.id === id);
  check('A5 agents end with the app by default', !state.settings.keepAgentsRunning && offers('keepAgents') && !offers('endAgents') && !offers('endAll'), state.settings);
  runCommand('keepAgents');
  check('A5 keeping them is shown in the status bar', await until(() => $('#statusRight [data-act="endAgents"]')) && offers('endAll') && !offers('keepAgents'));
  check('A5 the choice is saved', (await api.settings()).keepAgentsRunning === true);
  $('#statusRight [data-act="endAgents"]').click();
  check('A5 a click there turns it off', await until(() => !$('#statusRight [data-act="endAgents"]')) && (await api.settings()).keepAgentsRunning === false);
})
