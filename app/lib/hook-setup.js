// Installs and removes agents' hooks. A change is worked out first, shown to the user, and then written only if
// the file is still what they were shown.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { AGENTS } = require('./agents');

const home = () => ({ home: os.homedir(), vars: process.env });

function read(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch (err) { if (err.code === 'ENOENT') return ''; throw err; }
}

// { agent, name, file, installed, before, after }: `after` has the hooks if `before` does not, and the other way round.
function planHooks(agentId) {
  const { id, name, hooks } = AGENTS.find(a => a.id === agentId && a.hooks);
  const file = hooks.file(home());
  const before = read(file);
  try {
    const removed = hooks.remove(before);
    const installed = removed !== before;
    return { agent: id, name, file, installed, before, after: installed ? removed : hooks.add(before) };
  } catch (err) { throw new Error(`${file} could not be read as JSON, so it was left alone. ${err.message}`); }
}

function applyHooks(agentId, shown) {
  const { file, before, after } = planHooks(agentId);
  if (before !== shown) throw new Error(`${file} changed since it was shown. Nothing was written. Look at the change again.`);
  if (!after) return fs.rmSync(file, { force: true });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, after);
}

module.exports = { hookAgents: () => AGENTS.filter(a => a.hooks).map(({ id, name }) => ({ id, name })), planHooks, applyHooks };
