// One adapter per agent. An agent with nothing special to say is just a row here.

const { genericPrompt } = require('./prompts');

const AGENTS = [
  require('./claude'),
  require('./copilot'),
  { id: 'codex', name: 'Codex CLI', command: 'codex', bin: 'codex', icon: 'hubot' },
  { id: 'gemini', name: 'Gemini CLI', command: 'gemini', bin: 'gemini', icon: 'star-full' },
  { id: 'opencode', name: 'OpenCode', command: 'opencode', bin: 'opencode', icon: 'code' },
  { id: 'aider', name: 'Aider', command: 'aider', bin: 'aider', icon: 'tools' },
  { id: 'shell', name: 'Shell', command: '', bin: null, icon: 'terminal' },
];

function findAgent(id, command) {
  return AGENTS.find(a => a.id === id) || { id: 'custom', name: command || 'Custom', icon: 'terminal' };
}

function isWaiting(agent, lines) {
  return genericPrompt(lines) || Boolean(agent.isPrompt?.(lines));
}

module.exports = { AGENTS, findAgent, isWaiting };
