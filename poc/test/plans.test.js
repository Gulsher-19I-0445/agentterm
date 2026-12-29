const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PtyHost } = require('../host/client');
const { Sessions } = require('../lib/sessions');
const { detectShells } = require('../lib/shells');
const { cleanup, tempDir, tempRepo, write, until } = require('./helpers');

const FAKE = path.join(__dirname, 'fake-agent.js').split('\\').join('/');
const homes = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'agentterm-test-homes-')));
process.env.CLAUDE_CONFIG_DIR = path.join(homes, 'claude');
process.env.COPILOT_HOME = path.join(homes, 'copilot');
const copilotFile = (conversation, ...rest) => path.join(process.env.COPILOT_HOME, 'session-state', conversation, ...rest);
const claudePlan = conversation => path.join(process.env.CLAUDE_CONFIG_DIR, 'plans', `${conversation}.md`);

test.after(() => fs.rmSync(homes, { recursive: true, force: true, maxRetries: 10 }));

function open(t) {
  const dir = tempDir(t, 'data');
  const latest = new Map(); // session id -> last session:plans event
  const sessions = new Sessions({
    openHost: () => PtyHost.open(dir), findHost: () => PtyHost.find(dir), dataDir: dir,
    send: (channel, event) => { if (channel === 'session:plans') latest.set(event.id, event); },
  });
  cleanup(t, () => sessions.closeAll());
  const start = async (folder, agentId, args = '', kind = 'powershell') => {
    const shell = (await detectShells()).find(s => s.kind === kind);
    const command = args && `node "${FAKE}" ${args}`;
    return (await sessions.create({ agentId, command, folder, shell, isolate: false })).id;
  };
  const plans = id => latest.get(id)?.plans ?? [];
  return { sessions, start, plans, latest, has: (id, file) => until(() => plans(id).includes(file), `${file} to reach its session`) };
}
const settle = () => new Promise(resolve => setTimeout(resolve, 2500)); // two checks, for "this never happens"

test.describe('plans', { concurrency: 4 }, () => {
  for (const kind of ['powershell', 'gitbash']) {
    test(`two Claude sessions in one folder each get their own plan (${kind})`, async t => {
      const [folder, app] = [tempDir(t), open(t)];
      const [a, b] = await Promise.all([app.start(folder, 'claude', `claude a-${kind}`, kind), app.start(folder, 'claude', `claude b-${kind}`, kind)]);
      await Promise.all([app.has(a, claudePlan(`a-${kind}`)), app.has(b, claudePlan(`b-${kind}`))]);
      assert.deepEqual([app.plans(a), app.plans(b)], [[claudePlan(`a-${kind}`)], [claudePlan(`b-${kind}`)]]);
    });
  }

  test('a Claude started in another terminal, in the same folder, is not ours', async t => {
    const [folder, app] = [tempDir(t), open(t)];
    const id = await app.start(folder, 'claude', 'claude ours');
    const outside = spawn(process.execPath, [FAKE, 'claude', 'outside'], { cwd: folder, stdio: 'ignore' });
    cleanup(t, () => new Promise(resolve => { outside.once('exit', resolve); outside.kill(); }));
    await app.has(id, claudePlan('ours'));
    await until(() => fs.existsSync(claudePlan('outside')), 'the other agent to write its plan');
    await settle();
    assert.deepEqual(app.plans(id), [claudePlan('ours')]);
  });

  test('a plansDirectory inside the project is named like any other project file', async t => {
    const [folder, app] = [tempRepo(t), open(t)];
    await app.has(await app.start(folder, 'claude', 'claude inside my-plans/inside.md'), 'my-plans/inside.md');
  });

  test('a Claude typed into a plain shell session is found', async t => {
    const [folder, app] = [tempDir(t), open(t)];
    const id = await app.start(folder, 'shell');
    app.sessions.get(id).write(`node "${FAKE}" claude typed\r`);
    await app.has(id, claudePlan('typed'));
  });

  test("Copilot's plan and files go to its own session, and each edit is reported", async t => {
    const [folder, app] = [tempDir(t), open(t)];
    const quiet = await app.start(folder, 'shell');
    const id = await app.start(folder, 'copilot', 'copilot first');
    const files = [copilotFile('first', 'plan.md'), copilotFile('first', 'files', 'notes', 'design.md')];
    await until(() => app.plans(id).length === 2, 'both files');
    assert.deepEqual([app.plans(id), app.plans(quiet)], [files, []]);
    fs.writeFileSync(files[0], '# Plan, second version\n');
    await until(() => app.latest.get(id).touched.join() === files[0], 'the edit to be reported');
    assert.match((await app.sessions.get(id).file(files[0])).modified, /second version/);
    fs.rmSync(files[1]);
    await until(() => app.plans(id).length === 1, 'the deleted file to go');
  });

  test('a resumed Copilot conversation moves to the session that resumed it, and older ones stay out', async t => {
    const [folder, app] = [tempDir(t), open(t)];
    const old = [{ type: 'session.start', timestamp: '2026-01-01T00:00:00.000Z', data: { context: { cwd: folder } } }];
    for (const name of ['resumed', 'finished']) {
      write(copilotFile(name), 'events.jsonl', old.map(e => `${JSON.stringify(e)}\n`).join(''));
      write(copilotFile(name), 'plan.md', '# Old\n');
    }
    const id = await app.start(folder, 'copilot', 'copilot resumed --resume');
    await app.has(id, copilotFile('resumed', 'plan.md'));
    await settle();
    assert.deepEqual(app.plans(id), [copilotFile('resumed', 'plan.md')]);
  });

  test('a plan stays after its agent exits', async t => {
    const [folder, app] = [tempDir(t), open(t)];
    const id = await app.start(folder, 'claude', 'claude brief --exit');
    await app.has(id, claudePlan('brief'));
    app.sessions.get(id).write('\r');
    const running = () => fs.readdirSync(path.join(process.env.CLAUDE_CONFIG_DIR, 'sessions'))
      .some(name => fs.readFileSync(path.join(process.env.CLAUDE_CONFIG_DIR, 'sessions', name), 'utf8').includes('"brief"'));
    await until(() => { try { return !running(); } catch { return false; } }, 'the agent to exit'); // a file may go mid-read
    await settle();
    assert.deepEqual(app.plans(id), [claudePlan('brief')]);
  });

  test('a Claude conversation resumed in another session brings its plan', async t => {
    const [folder, app] = [tempDir(t), open(t)];
    await app.has(await app.start(folder, 'claude', 'claude again'), claudePlan('again'));
    await app.has(await app.start(folder, 'claude', 'claude again --resume'), claudePlan('again'));
  });

  test("a Claude started by an npm launcher in Git Bash is found", async t => {
    const [folder, app] = [tempDir(t), open(t)];
    write(folder, 'launcher', `#!/bin/sh\nexec node "${FAKE}" "$@"\n`);
    const shell = (await detectShells()).find(s => s.kind === 'gitbash');
    const { id } = await app.sessions.create({ agentId: 'claude', command: './launcher claude npm', folder, shell, isolate: false });
    await app.has(id, claudePlan('npm'));
  });

  test('a plan path on a network share is never opened', async t => {
    const { records } = require('../lib/agents/claude');
    const home = tempDir(t);
    const entry = planFilePath => `${JSON.stringify({ attachment: { planFilePath } })}\n`;
    write(home, '.claude/projects/p/c.jsonl', entry('\\\\server\\share\\x.md') + entry('//server/share/x.md') + entry('C:\\plans\\x.md'));
    assert.deepEqual(await records({ home, vars: {}, toNative: p => p }).files({ conversation: 'c' }), ['C:\\plans\\x.md']);
  });

  test('unreadable agent files are ignored', async t => {
    const [folder, app] = [tempDir(t), open(t)];
    write(path.join(process.env.CLAUDE_CONFIG_DIR, 'sessions'), '99999999.json', '{"pid": 1');
    write(path.join(process.env.CLAUDE_CONFIG_DIR, 'sessions'), '99999998.json', '{}');
    write(copilotFile('broken'), 'events.jsonl', '"session.start" not json\n{"type":"session.start"}\n');
    await app.has(await app.start(folder, 'claude', 'claude fine'), claudePlan('fine'));
  });
});
