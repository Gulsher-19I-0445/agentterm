const fsp = require('fs').promises;
const path = require('path');
const { walk } = require('../changes');
const { JsonLines } = require('../jsonl');
const { EVENTS, bashCommand, powershellCommand, readEvent } = require('./hooks');
const { menuPrompt } = require('./prompts');
const { UsageTally } = require('../usage');

const MENU = { hint: /\b(enter to (confirm|select)|esc to cancel|cancel with esc)\b/i, question: /\b(Do you want to|Do you trust|Confirm folder trust)\b/i };
const PICKS_CONVERSATION = /\s(--continue|(--resume|-r|--session-id)([= ][\w-]+)?)(?=\s|$)/g;
const MAX_FILES = 200;
const LAUNCHES = new Set(['session.start', 'session.resume']);

const configDir = ({ home, vars, toNative = p => p }) => (vars.COPILOT_HOME ? toNative(vars.COPILOT_HOME) : path.join(home, '.copilot'));

// Copilot reads every file in its hooks folder, so ours is a file of its own.
const hooks = {
  file: home => path.join(configDir(home), 'hooks', 'agentterm.json'),
  add: () => `${JSON.stringify({
    version: 1,
    hooks: Object.fromEntries(EVENTS.map(event => [event, [{
      type: 'command', bash: bashCommand('copilot', event), powershell: powershellCommand('copilot', event), timeoutSec: 5,
      ...(event === 'PreToolUse' && { matcher: 'ask_user' }),
    }]])),
  }, null, 2)}\n`,
  remove: () => '',
  read: readEvent,
};

// Copilot keeps session-state/<conversation>/ with plan.md, files/ and events.jsonl, which records the folder
// each time the conversation is started or resumed. It does not record a process id.
function records({ home, vars, toNative }) {
  const dir = path.join(configDir({ home, vars, toNative }), 'session-state');
  const logs = new Map(); // conversation -> { events, cwd, startedAt }
  const usages = new Map(); // conversation -> { events, tally, premiumRequests }

  async function run(id, since) {
    const file = path.join(dir, id, 'events.jsonl');
    const stat = await fsp.stat(file).catch(() => null);
    if (!stat || stat.mtimeMs < since) return null;
    if (!logs.has(id)) logs.set(id, { events: new JsonLines(file), cwd: null, startedAt: 0 });
    const log = logs.get(id);
    for (const { type, timestamp, data } of await log.events.read([...LAUNCHES])) {
      if (!LAUNCHES.has(type)) continue;
      log.startedAt = Date.parse(timestamp) || log.startedAt;
      if (typeof data?.context?.cwd === 'string') log.cwd = toNative(data.context.cwd);
    }
    return log.cwd && { id, conversation: id, pid: null, cwd: log.cwd, startedAt: log.startedAt };
  }

  async function filesIn(folder) {
    const files = [];
    await walk(folder, MAX_FILES, async (_rel, abs) => files.push(abs));
    return files;
  }

  return {
    async runs(since) {
      const ids = await fsp.readdir(dir).catch(() => []);
      return (await Promise.all(ids.map(id => run(id, since)))).filter(Boolean);
    },
    async usage({ id }) {
      const file = path.join(dir, id, 'events.jsonl');
      if (!usages.has(id)) usages.set(id, { events: new JsonLines(file), tally: new UsageTally(), premiumRequests: null });
      const found = usages.get(id);
      for (const { type, data } of await found.events.read(['"session.usage_record"', '"session.usage_checkpoint"'], () => found.tally.addUnreadable())) {
        if (type === 'session.usage_checkpoint') found.premiumRequests = data?.totalPremiumRequests;
        if (type !== 'session.usage_record') continue;
        const { accounting, inputTokens: input, cacheReadTokens: cached = 0, outputTokens: output, maxPromptTokens: limit, interactionType } = data?.usage ?? {};
        found.tally.add(accounting?.usageId, { input, cached, output, limit, isMain: interactionType === 'conversation-agent' });
      }
      return found.tally.total(`the usage events in ${file}`, found.premiumRequests);
    },
    files: async ({ id }) => [path.join(dir, id, 'plan.md'), ...await filesIn(path.join(dir, id, 'files'))],
  };
}

module.exports = {
  id: 'copilot', name: 'Copilot CLI', command: 'copilot', bin: 'copilot', icon: 'copilot',
  isPrompt: lines => menuPrompt(lines, MENU),
  resume: (command, conversation) => `${command.replace(PICKS_CONVERSATION, '')} --resume=${conversation}`,
  records, hooks,
};
