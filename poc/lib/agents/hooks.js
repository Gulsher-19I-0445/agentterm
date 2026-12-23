// Hooks for agents that use Claude Code's event names. Each hook posts its event to the app that started the
// agent, at the address in AGENTTERM_HOOKS, and does nothing for an agent started anywhere else.

const path = require('path');
const { isLocal } = require('../paths');

const EVENT_STATUS = {
  UserPromptSubmit: 'working', PreToolUse: 'needs-you', PermissionRequest: 'needs-you',
  PostToolUse: 'working', PostToolUseFailure: 'working', Stop: 'idle', SessionEnd: null,
};
const WRITES = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'create', 'edit']);
const OURS = 'AGENTTERM_HOOKS';
const CURL = `-s -m 2 --noproxy '*' --data-binary '@-'`;

const bashCommand = (agent, event) => `[ -z "$${OURS}" ] || curl ${CURL} "$${OURS}/${agent}/${event}" >/dev/null 2>&1 || true`;
const powershellCommand = (agent, event) => `if ($env:${OURS}) { curl.exe ${CURL} "$env:${OURS}/${agent}/${event}" | Out-Null }; exit 0`;

const isOurs = handler => [handler.command, handler.bash, handler.powershell].some(text => text?.includes(OURS));

// What an event says: the session's new status (null hands it back to the heuristics, undefined says nothing)
// and the files the agent wrote.
function readEvent(event, { agent_id: subagent, tool_name: name, tool_input: input, cwd }) {
  const file = event === 'PostToolUse' && WRITES.has(name) && (input?.file_path || input?.notebook_path || input?.path);
  const wrote = typeof file === 'string' && typeof cwd === 'string' ? [path.resolve(cwd, file)].filter(isLocal) : [];
  return { status: subagent && event !== 'PermissionRequest' ? undefined : EVENT_STATUS[event], wrote };
}

module.exports = { EVENTS: Object.keys(EVENT_STATUS), bashCommand, powershellCommand, isOurs, readEvent };
