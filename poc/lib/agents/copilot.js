const { menuPrompt } = require('./prompts');

const MENU = { hint: /\b(enter to (confirm|select)|esc to cancel|cancel with esc)\b/i, question: /\b(Do you want to|Do you trust|Confirm folder trust)\b/i };

module.exports = {
  id: 'copilot', name: 'Copilot CLI', command: 'copilot', bin: 'copilot', icon: 'copilot',
  isPrompt: lines => menuPrompt(lines, MENU),
};
