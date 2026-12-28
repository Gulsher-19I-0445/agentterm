const fsp = require('fs').promises;
const path = require('path');
const { JsonLines } = require('../jsonl');
const { isLocal } = require('../paths');
const { EVENTS, bashCommand, isOurs, readEvent } = require('./hooks');
const { menuPrompt } = require('./prompts');
const { UsageTally } = require('../usage');

const MENU = { hint: /\b(enter to (confirm|select)|esc to cancel)\b/i, question: /\b(Do you want to|Would you like to|Trust this folder)\b/i };

const PICKS_CONVERSATION = /\s(--continue|-c|(--resume|-r|--session-id)([= ][\w-]+)?)(?=\s|$)/g;

const list = dir => fsp.readdir(dir).catch(() => []);

const configDir = ({ home, vars, toNative = p => p }) => (vars.CLAUDE_CONFIG_DIR ? toNative(vars.CLAUDE_CONFIG_DIR) : path.join(home, '.claude'));

// Only these tools wait for the user without asking for permission.
const MATCHER = { PreToolUse: 'AskUserQuestion|ExitPlanMode' };

// Hooks live in settings.json among the user's own settings and hooks.
const hooks = {
  file: home => path.join(configDir(home), 'settings.json'),
  add(text) {
    const settings = text.trim() ? JSON.parse(text) : {};
    settings.hooks ??= {};
    for (const event of EVENTS) {
      const matcher = MATCHER[event] && { matcher: MATCHER[event] };
      settings.hooks[event] = [...settings.hooks[event] ?? [], { ...matcher, hooks: [{ type: 'command', command: bashCommand('claude', event), timeout: 5 }] }];
    }
    return format(settings, text);
  },
  // Returns the text unchanged when none of the hooks are ours.
  remove(text) {
    const settings = text.trim() ? JSON.parse(text) : {};
    let found = false;
    for (const [event, groups] of Object.entries(settings.hooks ?? {})) {
      const kept = groups.map(group => ({ ...group, hooks: group.hooks.filter(h => !isOurs(h)) }));
      if (kept.every((group, i) => group.hooks.length === groups[i].hooks.length)) continue;
      found = true;
      settings.hooks[event] = kept.filter((group, i) => group.hooks.length || !groups[i].hooks.length);
      if (!settings.hooks[event].length) delete settings.hooks[event];
    }
    if (!found) return text;
    if (!Object.keys(settings.hooks).length) delete settings.hooks;
    return format(settings, text);
  },
  read: readEvent,
};

// Keeps the file's own indentation and last line.
function format(settings, like) {
  const indent = /^[{[]\r?\n([ \t]+)/.exec(like)?.[1] ?? 2;
  const text = JSON.stringify(settings, null, indent) + (!like || /\n$/.test(like) ? '\n' : '');
  return like.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text;
}

// Claude Code keeps sessions/<pid>.json for each running process and names its plan file in the transcript,
// projects/<folder>/<conversation>.jsonl. The name is the full path, so a custom plansDirectory needs no special case.
function records({ home, vars, toNative }) {
  const dir = configDir({ home, vars, toNative });
  const transcripts = new Map(); // conversation -> { file, log, plans, tally, usageLogs }

  async function transcript(conversation) {
    if (transcripts.has(conversation)) return transcripts.get(conversation);
    for (const folder of await list(path.join(dir, 'projects'))) {
      const file = path.join(dir, 'projects', folder, `${conversation}.jsonl`);
      if (!await fsp.access(file).then(() => true, () => false)) continue;
      transcripts.set(conversation, { file, log: new JsonLines(file), plans: new Set(), tally: new UsageTally(), usageLogs: new Map() });
      return transcripts.get(conversation);
    }
    return null; // written once the conversation has a message
  }

  return {
    // A process moves to a new conversation on /clear, so a run is one conversation in one process.
    async runs() {
      const names = (await list(path.join(dir, 'sessions'))).filter(name => /^\d+\.json$/.test(name));
      const runs = await Promise.all(names.map(async name => {
        try {
          const { pid, sessionId, cwd, startedAt } = JSON.parse(await fsp.readFile(path.join(dir, 'sessions', name), 'utf8'));
          const conversation = path.basename(sessionId);
          return { id: `${pid}/${conversation}`, pid, cwd: toNative(cwd), startedAt, conversation };
        } catch { return null; }
      }));
      return runs.filter(Boolean);
    },
    async files({ conversation }) {
      const found = await transcript(conversation);
      if (!found) return [];
      for (const { attachment } of await found.log.read(['"planFilePath"'])) {
        if (typeof attachment?.planFilePath !== 'string' || attachment.isSubAgent) continue;
        const file = toNative(attachment.planFilePath);
        if (isLocal(file)) found.plans.add(file);
      }
      return [...found.plans];
    },
    // Each reply names its message on every line it is split over. Subagents have transcripts of their own.
    async usage({ conversation }) {
      const found = await transcript(conversation);
      if (!found) return null;
      const subagents = path.join(path.dirname(found.file), conversation, 'subagents');
      const files = [found.file, ...(await list(subagents)).filter(name => name.endsWith('.jsonl')).map(name => path.join(subagents, name))];
      for (const file of files) {
        if (!found.usageLogs.has(file)) found.usageLogs.set(file, new JsonLines(file));
        for (const { type, isSidechain, message } of await found.usageLogs.get(file).read(['"assistant"'], () => found.tally.addUnreadable())) {
          if (type !== 'assistant' || message?.model === '<synthetic>') continue; // a notice, not a model's reply
          const { input_tokens: fresh, cache_creation_input_tokens: written = 0, cache_read_input_tokens: cached = 0, output_tokens: output } = message?.usage ?? {};
          found.tally.add(message?.id, { input: fresh + written + cached, cached, output, isMain: file === found.file && !isSidechain });
        }
      }
      return found.tally.total(`the replies in ${found.file}`);
    },
    canResume: async ({ conversation }) => Boolean(await transcript(conversation)),
  };
}

module.exports = {
  id: 'claude', name: 'Claude Code', command: 'claude', bin: 'claude', icon: 'sparkle',
  isPrompt: lines => menuPrompt(lines, MENU),
  resume: (command, conversation) => `${command.replace(PICKS_CONVERSATION, '')} --resume ${conversation}`,
  records, hooks,
};
