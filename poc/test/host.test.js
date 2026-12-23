const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { PtyHost } = require('../host/client');
const { detectShells, launchSpec } = require('../lib/shells');
const { addWorktree } = require('../lib/git');
const { cleanup, tempDir, tempRepo, until, git } = require('./helpers');

const env = { ...process.env, TERM: 'xterm-256color' };

async function openHost(t, dir) {
  const host = await PtyHost.open(dir);
  host.text = '';
  host.exits = [];
  host.on('data', (_id, data) => { host.text += data; });
  host.on('exit', (id, code) => host.exits.push([id, code]));
  cleanup(t, () => host.close());
  return host;
}

test.describe('pty host', { concurrency: true }, () => {
  test('PTYs end when the last client goes away, unless one asked to keep them', async t => {
    const dir = tempDir(t);
    const [shell] = await detectShells();
    const [first, other] = [await PtyHost.open(dir), await PtyHost.open(dir)];
    await first.spawn({ id: 'one', cols: 80, rows: 24, env, ...launchSpec(shell, '', dir) });
    const ended = new Promise(resolve => other.once('exit', resolve));
    await first.close();
    assert.equal(await Promise.race([ended, new Promise(resolve => setTimeout(resolve, 1500, 'runs'))]), 'runs');
    await other.close();
    await new Promise(resolve => setTimeout(resolve, 2000)); // looking earlier would be a client that goes away too
    assert.deepEqual((await openHost(t, dir)).running, []);
  });

  test('a PTY kept running outlives the client that started it, and an explicit kill ends it', async t => {
    const dir = tempDir(t);
    const [shell] = await detectShells();
    const first = await PtyHost.open(dir);
    first.keepRunning(true);
    await first.spawn({ id: 'one', cols: 80, rows: 24, env, ...launchSpec(shell, '', dir) });
    await first.close();
    const second = await openHost(t, dir);
    assert.deepEqual(second.running.map(({ id }) => id), ['one']);
    await second.attach('one');
    second.write('one', 'echo still-$(1+1)-alive\r');
    await until(() => second.text.includes('still-2-alive'), 'the reattached PTY to answer');
    second.kill('one');
    await until(() => second.exits.length, 'the PTY to end');
  });

  test('a client without the token gets nothing', async t => {
    const dir = tempDir(t);
    await openHost(t, dir);
    const { pipe } = JSON.parse(fs.readFileSync(path.join(dir, 'pty-host.json'), 'utf8'));
    const received = await new Promise(resolve => {
      let text = '';
      const socket = net.connect(pipe, () => socket.write('{"type":"hello","token":"wrong"}\n'));
      socket.on('data', d => { text += d; });
      socket.on('error', () => {});
      socket.on('close', () => resolve(text));
    });
    assert.equal(received, '');
  });

  test('a program that cannot start is reported, and the host keeps working', async t => {
    const dir = tempDir(t);
    const host = await openHost(t, dir);
    await assert.rejects(host.spawn({ id: 'bad', cols: 80, rows: 24, env, cwd: dir, file: 'no-such-program.exe', args: [] }));
    const [shell] = await detectShells();
    await host.spawn({ id: 'good', cols: 80, rows: 24, env, ...launchSpec(shell, '', dir) });
    host.kill('good');
    await until(() => host.exits.length, 'the PTY to end');
  });
});

// "Launches agents correctly" for every shell on this machine: right folder, quoting intact, shell stays open.
test('each shell runs the command in the folder and stays open', async t => {
  const shells = await detectShells();
  t.diagnostic(`shells found: ${shells.map(s => s.name).join(', ')}`);
  await Promise.all(shells.map(shell => t.test(shell.name, async t => {
    const root = tempRepo(t);
    const posix = shell.kind === 'gitbash' || shell.kind === 'wsl' || shell.kind === 'posix';
    const dir = path.join(path.dirname(root), 'work tree');
    await addWorktree(root, dir, 'agent/x', { forWsl: shell.kind === 'wsl' });
    const host = await openHost(t, tempDir(t, 'data'));
    const command = posix ? 'echo "[$(basename "$PWD")]" \'a  "b"\'; git rev-parse --abbrev-ref HEAD' : 'echo "[$(Split-Path -Leaf $PWD)]" \'a  "b"\'; git rev-parse --abbrev-ref HEAD';
    await host.spawn({ id: 's', cols: 100, rows: 30, env, ...launchSpec(shell, command, dir) });
    await until(() => host.text.includes('[work tree]') && host.text.includes('a  "b"') && host.text.includes('agent/x'), `${shell.name}: ${JSON.stringify(host.text)}`, 40000)
      .catch(err => { throw new Error(`${err.message}\n${JSON.stringify(host.text)}`); });
    await until(() => { host.write('s', posix ? 'echo open-$((40+2))\r' : 'echo open-$(40+2)\r'); return new Promise(r => setTimeout(() => r(host.text.includes('open-42')), 700)); }, 'the shell to stay open');
    assert.deepEqual(host.exits, []);
    host.kill('s');
    await until(() => host.exits.length, 'the shell to end');
    assert.match(git(dir, 'status', '--short', '--branch'), /agent\/x/); // Windows git still follows the link
  })));
});
