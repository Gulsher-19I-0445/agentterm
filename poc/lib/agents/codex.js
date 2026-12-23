const fsp = require('fs').promises;
const path = require('path');

const DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_LINE_BYTES = 256 * 1024; // it also holds the model's instructions

const list = dir => fsp.readdir(dir).catch(() => []);

async function firstLine(file) {
  const handle = await fsp.open(file);
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(FIRST_LINE_BYTES), 0, FIRST_LINE_BYTES, 0);
    return buffer.toString('utf8', 0, bytesRead).split('\n', 1)[0];
  } finally { await handle.close(); }
}

// Codex writes sessions/<year>/<month>/<day>/rollout-<time>-<conversation>.jsonl, dated in local time.
// Its first line names the conversation and folder, but no process.
function records({ home, vars, toNative }) {
  const dir = path.join(vars.CODEX_HOME ? toNative(vars.CODEX_HOME) : path.join(home, '.codex'), 'sessions');
  const found = new Map(); // file -> run, or null when it is not a conversation of the user's

  async function run(file) {
    if (found.has(file)) return found.get(file);
    let entry;
    try { entry = JSON.parse(await firstLine(file)); } catch { return null; } // still being written
    const { id, cwd, timestamp, source } = entry.payload ?? {};
    const mine = entry.type === 'session_meta' && typeof id === 'string' && typeof cwd === 'string' && typeof source !== 'object'; // an object is a subagent
    found.set(file, mine ? { id, conversation: id, pid: null, cwd: toNative(cwd), startedAt: Date.parse(timestamp) } : null);
    return found.get(file);
  }

  return {
    async runs(since) {
      const runs = [];
      for (let day = since - DAY_MS; day < Date.now() + DAY_MS; day += DAY_MS) {
        const date = new Date(day);
        const folder = path.join(dir, String(date.getFullYear()), ...[date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')));
        for (const name of await list(folder)) if (/^rollout-.*\.jsonl$/.test(name)) runs.push(await run(path.join(folder, name)));
      }
      return runs.filter(r => r?.startedAt >= since);
    },
    files: async () => [],
  };
}

module.exports = {
  id: 'codex', name: 'Codex CLI', command: 'codex', bin: 'codex', icon: 'hubot',
  resume: (command, conversation) => `${command.replace(/\sresume\b.*$/, '')} resume ${conversation}`,
  records,
};
