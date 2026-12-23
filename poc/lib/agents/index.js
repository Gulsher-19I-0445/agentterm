// One adapter per agent. An agent with nothing special to say is just a row here.

const { genericPrompt } = require('./prompts');

const AGENTS = [
  require('./claude'),
  require('./copilot'),
  require('./codex'),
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

const canResume = conversation => Boolean(conversation && findAgent(conversation.agent).resume);

// The command that continues a conversation, given the command its session was started with.
function resumeCommand({ agent, command }, conversation) {
  if (!/^[\w-]+$/.test(conversation.id)) throw new Error('This conversation has an id that is not safe to run'); // it is read from the agent's files
  const { command: own, resume } = findAgent(conversation.agent);
  return resume(agent.id === conversation.agent ? command : own, conversation.id); // an agent typed into a plain shell has only its own
}

// What a hook event says about its session: { status, wrote }.
const readHook = (agentId, event, payload) => findAgent(agentId).hooks?.read(event, payload) ?? { wrote: [] };

module.exports = { AGENTS, findAgent, isWaiting, readHook, canResume, resumeCommand };
