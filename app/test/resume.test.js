const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PtyHost } = require('../host/client');
const { resumeCommand } = require('../lib/agents');
const { Sessions } = require('../lib/sessions');
const { detectShells } = require('../lib/shells');
const { cleanup, tempDir, tempRepo, write, until } = require('./helpers');

const FAKE = path.join(__dirname, 'fake-agent.js').split('\\').join('/');
const homes = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'agentterm-test-homes-')));
for (const [name, dir] of [['CLAUDE_CONFIG_DIR', 'claude'], ['COPILOT_HOME', 'copilot'], ['CODEX_HOME', 'codex']]) process.env[name] = path.join(homes, dir);
test.after(() => fs.rmSync(homes, { recursive: true, force: true, maxRetries: 10 }));

// One run of the app on a data folder. A second one stands for the next start.
function open(t, dir) {
  const text = new Map();
  const sessions = new Sessions({
    openHost: () => PtyHost.open(dir), findHost: () => PtyHost.find(dir), dataDir: dir,
    send: (channel, e) => { if (channel === 'pty:data') text.set(e.id, (text.get(e.id) || '') + e.data); },
  });
  cleanup(t, () => sessions.closeAll());
  return { sessions, text: id => text.get(id) || '' };
}
const powershell = async () => (await detectShells())[0];

test.describe('resume', { concurrency: 3 }, () => {
  for (const agent of ['claude', 'copilot', 'codex']) {
    test(`a ${agent} conversation continues after the app restarts, in its worktree`, async t => {
      const [dir, shell, id] = [tempDir(t, 'data'), await powershell(), `talk-${agent}`];
      const before = open(t, dir);
      const old = await before.sessions.create({ agentId: agent, command: `node "${FAKE}" ${agent} ${id}`, folder: tempRepo(t), isolate: true, shell });
      before.sessions.get(old.id).rename('My work');
      await until(() => before.sessions.record(old.id).conversation?.id === id, 'the conversation to be linked');
      await before.sessions.closeAll();

      const after = open(t, dir);
      assert.deepEqual(after.sessions.previous().map(p => [p.name, p.resumes]), [['My work', true]]);
      const info = await after.sessions.resume(old.id, shell);
      await until(() => after.text(info.id).includes(`resumed-${id}`), 'the agent to be told which conversation');
      assert.deepEqual([info.name, info.root, info.folder, info.worktree, info.project], ['My work', old.root, old.folder, old.worktree, old.folder]);
      assert.deepEqual(after.sessions.previous(), []);
    });
  }

  test('an agent that cannot resume starts again in the same folder', async t => {
    const [dir, folder, shell] = [tempDir(t, 'data'), tempDir(t), await powershell()];
    const { sessions, text } = open(t, dir);
    const old = await sessions.create({ agentId: 'custom', command: 'echo "in-$(Split-Path -Leaf $PWD)"', folder, isolate: false, shell });
    await sessions.close(old.id);
    assert.equal(sessions.previous()[0].resumes, false);
    const info = await sessions.resume(old.id, shell);
    await until(() => text(info.id).includes(`in-${path.basename(folder)}`), 'the command to run again');
  });

  test('a resumed session is shown even if the list cannot be saved', async t => {
    const [dir, folder, shell] = [tempDir(t, 'data'), tempDir(t), await powershell()];
    const { sessions } = open(t, dir);
    const old = await sessions.create({ agentId: 'shell', command: '', folder, isolate: false, shell });
    await sessions.close(old.id);
    const rename = fs.renameSync;
    t.mock.method(fs, 'renameSync', (from, to) => { // something holds the file when the old session is taken out
      if (to === path.join(dir, 'sessions.json') && !fs.readFileSync(from, 'utf8').includes(old.id)) throw new Error('EPERM: in use');
      rename(from, to);
    });
    const info = await sessions.resume(old.id, shell);
    assert.equal(sessions.get(info.id).isRunning, true);
    assert.deepEqual(sessions.previous(), []); // or a click would start a second agent on the same conversation
  });

  test('a session whose folder is gone stays in the list', async t => {
    const [dir, folder, shell] = [tempDir(t, 'data'), tempDir(t), await powershell()];
    const { sessions } = open(t, dir);
    const old = await sessions.create({ agentId: 'shell', command: '', folder, isolate: false, shell });
    await sessions.close(old.id);
    await until(() => { try { fs.rmdirSync(folder); return true; } catch { return false; } }, 'the folder to be free');
    await assert.rejects(sessions.resume(old.id, shell), /Folder not found/);
    assert.equal(sessions.previous().length, 1);
    sessions.forget(old.id);
    assert.equal(open(t, dir).sessions.previous().length, 0);
  });

  test('an unreadable list is set aside, not lost', t => {
    const dir = tempDir(t, 'data');
    write(dir, 'sessions.json', '[{');
    assert.deepEqual(open(t, dir).sessions.previous(), []);
    assert.equal(fs.readFileSync(path.join(dir, 'sessions.json.unreadable'), 'utf8'), '[{');
  });

  test('the resume command keeps the flags the session was started with', () => {
    const command = (agent, text, by = agent) => resumeCommand({ agent: { id: by }, command: text }, { agent, id: 'abc-1' });
    assert.equal(command('claude', 'claude --model opus'), 'claude --model opus --resume abc-1');
    assert.equal(command('claude', 'claude -c --model opus --resume old-2'), 'claude --model opus --resume abc-1');
    assert.equal(command('copilot', 'copilot --resume=old --allow-all-tools'), 'copilot --allow-all-tools --resume=abc-1');
    assert.equal(command('codex', 'codex -c model=x resume --last'), 'codex -c model=x resume abc-1');
    assert.equal(command('claude', '', 'shell'), 'claude --resume abc-1');
    assert.throws(() => resumeCommand({ agent: { id: 'claude' }, command: 'claude' }, { agent: 'claude', id: 'x; rm -rf /' }));
  });
});
