const fsp = require('fs').promises;
const path = require('path');
const { JsonLines } = require('../jsonl');
const { isLocal } = require('../paths');
const { menuPrompt } = require('./prompts');

const MENU = { hint: /\b(enter to (confirm|select)|esc to cancel)\b/i, question: /\b(Do you want to|Would you like to|Trust this folder)\b/i };

const PICKS_CONVERSATION = /\s(--continue|-c|(--resume|-r|--session-id)([= ][\w-]+)?)(?=\s|$)/g;

const list = dir => fsp.readdir(dir).catch(() => []);

// Claude Code keeps sessions/<pid>.json for each running process and names its plan file in the transcript,
// projects/<folder>/<conversation>.jsonl. The name is the full path, so a custom plansDirectory needs no special case.
function records({ home, vars, toNative }) {
  const dir = vars.CLAUDE_CONFIG_DIR ? toNative(vars.CLAUDE_CONFIG_DIR) : path.join(home, '.claude');
  const transcripts = new Map(); // conversation -> { log, plans }

  async function transcript(conversation) {
    if (transcripts.has(conversation)) return transcripts.get(conversation);
    for (const folder of await list(path.join(dir, 'projects'))) {
      const file = path.join(dir, 'projects', folder, `${conversation}.jsonl`);
      if (!await fsp.access(file).then(() => true, () => false)) continue;
      transcripts.set(conversation, { log: new JsonLines(file), plans: new Set() });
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
    canResume: async ({ conversation }) => Boolean(await transcript(conversation)),
  };
}

module.exports = {
  id: 'claude', name: 'Claude Code', command: 'claude', bin: 'claude', icon: 'sparkle',
  isPrompt: lines => menuPrompt(lines, MENU),
  resume: (command, conversation) => `${command.replace(PICKS_CONVERSATION, '')} --resume ${conversation}`,
  records,
};
