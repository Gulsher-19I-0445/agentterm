const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { PtyHost } = require('../host/client');
const { Sessions } = require('../lib/sessions');
const { detectShells } = require('../lib/shells');
const { cleanup, tempDir, tempRepo, write, git, until } = require('./helpers');

function openSessions(t, dir = tempDir(t, 'data'), openHost = () => PtyHost.open(dir)) {
  const events = [];
  const sessions = new Sessions({
    openHost, findHost: () => PtyHost.find(dir),
    send: (channel, payload) => events.push({ channel, ...payload }), dataDir: dir,
  });
  cleanup(t, () => sessions.closeAll());
  const text = id => events.filter(e => e.channel === 'pty:data' && e.id === id).map(e => e.data).join('');
  const changed = (id, file) => events.some(e => e.channel === 'session:changes' && e.id === id && e.changes.some(c => c.path === file));
  return { sessions, events, text, changed, dir };
}
const options = (folder, shell, more) => ({ agentId: 'shell', command: '', folder, shell, isolate: false, ...more });
const findWsl = async t => (await detectShells()).find(s => s.kind === 'wsl') || (t.skip('WSL is not installed'), null);

test.describe('sessions', { concurrency: true }, () => {
  test('a session that cannot start leaves no worktree or branch behind', async t => {
    const root = tempRepo(t);
    const { sessions, dir } = openSessions(t);
    const [shell] = await detectShells();
    await assert.rejects(sessions.create(options(root, { ...shell, file: 'no-such-shell.exe' }, { isolate: true })));
    assert.equal(git(root, 'branch', '--list', 'agent/*'), '');
    assert.equal(git(root, 'worktree', 'list').trim().split('\n').length, 1);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'worktrees')), []);
  });

  test('isolating a folder that is not committed yet works', async t => {
    const root = tempRepo(t);
    write(root, 'new folder/x.txt', 'x');
    const { sessions, text, events } = openSessions(t);
    const [shell] = await detectShells();
    const info = await sessions.create(options(path.join(root, 'new folder'), shell, { isolate: true, command: 'echo "ready-$(40+2)"' }));
    await until(() => text(info.id).includes('ready-42'), 'the shell to run');
    assert.ok(!events.some(e => e.channel === 'pty:exit'));
  });

  test('a program that no session started ends when the app starts', async t => {
    const dir = tempDir(t, 'data');
    const [shell] = await detectShells();
    const other = await PtyHost.open(dir);
    other.keepRunning(true);
    await other.spawn({ id: 'left', cols: 80, rows: 24, env: process.env, file: shell.file, args: [], cwd: dir });
    await other.close();
    await openSessions(t, dir).sessions.reattach();
    await until(async () => { const host = await PtyHost.find(dir); await host.close(); return !host.running.length; }, 'the program to end');
  });

  test('a session still starting when the window closes does not start its agent', async t => {
    const dir = tempDir(t, 'data');
    let finishClosing;
    const slowCleanup = new Promise(resolve => { finishClosing = resolve; });
    const openHost = async () => {
      const host = await PtyHost.open(dir);
      const close = host.close.bind(host);
      host.close = async () => { await slowCleanup; await close(); };
      return host;
    };
    const { sessions } = openSessions(t, dir, openHost);
    sessions.keepRunning(true); // or the host would end what this looks for
    const [shell] = await detectShells();
    await sessions.create(options(tempRepo(t), shell));
    const late = sessions.create(options(tempRepo(t), shell)).then(info => info.id, () => null);
    const closed = sessions.closeAll();
    const lateId = await late;
    finishClosing();
    await closed;
    const host = await PtyHost.find(dir);
    for (const { id } of host.running) host.kill(id); // a failure must not leave a shell behind
    await host.close();
    assert.ok(!host.running.some(({ id }) => id === lateId), 'the late session is still running');
  });

  test('a WSL worktree is clean to git inside WSL, with Windows line endings on', async t => {
    const wsl = await findWsl(t);
    if (!wsl) return;
    const root = tempRepo(t);
    git(root, 'config', 'core.autocrlf', 'true');
    const { sessions } = openSessions(t);
    const info = await sessions.create(options(root, wsl, { isolate: true }));
    const status = execFileSync('wsl.exe', ['-d', wsl.distro, '--cd', info.root, '--exec', 'git', '-c', 'core.autocrlf=false', 'status', '--porcelain'], { encoding: 'utf8' });
    assert.equal(status, '');
  });

  test('a folder inside WSL can be opened and its changes are found', async t => {
    const wsl = await findWsl(t);
    if (!wsl) return;
    const run = (...args) => execFileSync('wsl.exe', ['-d', wsl.distro, '--exec', ...args], { encoding: 'utf8' }).trim();
    const linux = run('mktemp', '-d', '/tmp/agentterm-test-XXXXXX');
    cleanup(t, () => run('rm', '-rf', linux));
    const { sessions, changed } = openSessions(t);
    const info = await sessions.create(options(`\\\\wsl$\\${wsl.distro}${linux.split('/').join('\\')}`, wsl, { command: 'echo hi > made.txt' }));
    assert.match(info.root, /^\\\\wsl\.localhost\\/); // the name agents' folders are compared with
    await until(() => changed(info.id, 'made.txt'), 'the change to be found');
  });
});
