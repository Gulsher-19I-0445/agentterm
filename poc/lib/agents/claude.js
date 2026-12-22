const { menuPrompt } = require('./prompts');

const MENU = { hint: /\b(enter to (confirm|select)|esc to cancel)\b/i, question: /\b(Do you want to|Would you like to|Trust this folder)\b/i };

module.exports = {
  id: 'claude', name: 'Claude Code', command: 'claude', bin: 'claude', icon: 'sparkle',
  isPrompt: lines => menuPrompt(lines, MENU),
};
