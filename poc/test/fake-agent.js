// Writes what the real agents write (Claude Code 2.1.355; Copilot CLI as documented in its 0.0.400 source),
// then stays running. Usage: node fake-agent.js claude|copilot <conversation> [plan file, --resume or --exit]

const fs = require('fs');
const path = require('path');

const [agent, conversation, extra] = process.argv.slice(2);
const now = Date.now();
const save = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const line = entry => `${JSON.stringify(entry)}\n`;

if (agent === 'claude') {
  const home = process.env.CLAUDE_CONFIG_DIR;
  const planFilePath = path.resolve(extra?.endsWith('.md') ? extra : path.join(home, 'plans', `${conversation}.md`));
  save(path.join(home, 'sessions', `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: conversation, cwd: process.cwd(), startedAt: now, kind: 'interactive' }));
  if (extra === '--exit') process.on('exit', () => fs.rmSync(path.join(home, 'sessions', `${process.pid}.json`)));
  if (extra !== '--resume') save(path.join(home, 'projects', 'some-folder', `${conversation}.jsonl`),
    line({ type: 'user', message: 'say "planFilePath"' }) + line({ type: 'attachment', attachment: { type: 'plan_mode', isSubAgent: false, planFilePath } }));
  if (extra !== '--resume') save(planFilePath, `# Plan ${conversation}\n`);
} else {
  const dir = path.join(process.env.COPILOT_HOME, 'session-state', conversation);
  const context = { cwd: process.cwd() };
  const timestamp = new Date(now).toISOString();
  if (extra === '--resume') {
    fs.appendFileSync(path.join(dir, 'events.jsonl'), line({ type: 'session.resume', timestamp, data: { context } }));
  } else {
    save(path.join(dir, 'events.jsonl'), line({ type: 'session.start', timestamp, data: { sessionId: conversation, context } }));
    save(path.join(dir, 'plan.md'), `# Plan ${conversation}\n`);
    save(path.join(dir, 'files', 'notes', 'design.md'), '# Design\n');
  }
}
console.log(`agent-${process.pid}-ready`);
if (extra === '--exit') setTimeout(() => process.exit(), 4000);
else setInterval(() => {}, 1000);
