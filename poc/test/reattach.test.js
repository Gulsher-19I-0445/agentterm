const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { PtyHost } = require('../host/client');
const { Sessions } = require('../lib/sessions');
const { detectShells } = require('../lib/shells');
const { cleanup, tempDir, tempRepo, write, until } = require('./helpers');

// One run of the app on a data folder. A second one stands for the next start.
function open(t, dir) {
  const events = [];
  const sessions = new Sessions({
    openHost: () => PtyHost.open(dir), findHost: () => PtyHost.find(dir), dataDir: dir,
    send: (channel, e) => events.push({ channel, ...e }),
  });
  sessions.keepRunning(true);
  cleanup(t, () => sessions.closeAll());
  const of = (channel, id) => events.filter(e => e.channel === channel && (e.id ?? e.info?.id) === id);
  return {
    sessions, of,
    text: id => of('pty:data', id).map(e => e.data).join(''),
    changes: id => of('session:changes', id).at(-1)?.changes.map(c => `${c.status} ${c.path}${c.others ? ' (others)' : ''}`),
    restart: async () => { const next = open(t, dir); await next.sessions.reattach(); await next.sessions.showAll(); return next; },
  };
}
const start = async (app, folder, command = '') => {
  const [shell] = await detectShells();
  return app.sessions.create({ agentId: 'shell', command, folder, isolate: false, shell });
};

test.describe('reattach', { concurrency: true }, () => {
  for (const kind of ['git', 'snapshot']) {
    test(`a session runs on while the app is closed, and comes back with its screen, name and changes (${kind})`, async t => {
      const dir = tempDir(t, 'data');
      const root = kind === 'git' ? tempRepo(t, { 'a.txt': 'one\n' }) : tempDir(t);
      write(root, 'a.txt', 'edited before the session\n');
      const app = open(t, dir);
      const { id } = await start(app, root, '1..60 | % { "row-$_" }; Start-Sleep 5; "still-$(1+1)"');
      await until(() => app.text(id).includes('row-60'), 'the first output');
      app.sessions.get(id).rename('My work');
      write(root, 'a.txt', 'edited by the agent\n');
      await app.sessions.detachAll();
      write(root, 'b.txt', 'written while the app was closed\n');

      const next = await app.restart();
      const [{ info, screen }] = next.of('session:reattached', id);
      assert.deepEqual([info.name, info.mode, info.trackedFromRestart], ['My work', kind, false]);
      assert.match(screen, /row-1\r\n[^]*row-60/); // also what had scrolled away
      assert.deepEqual(next.sessions.previous(), []);
      await until(() => next.changes(id)?.length === 2, 'the changes');
      assert.deepEqual(next.changes(id), ['M a.txt', 'A b.txt']);
      assert.equal((await next.sessions.get(id).file('a.txt')).original, 'edited before the session\n');
      await until(() => next.text(id).includes('still-2'), 'output from after the restart');
      assert.ok(!next.text(id).includes('row-60'), 'the old output came twice');
      next.sessions.get(id).write('echo typed-$(3+4)\r');
      await until(() => next.text(id).includes('typed-7'), 'an answer to typing');
    });
  }

  test('no output is lost or doubled around a restart', async t => {
    const dir = tempDir(t, 'data');
    const app = open(t, dir);
    const { id } = await start(app, tempDir(t), '1..400 | % { "n$_."; Start-Sleep -Milliseconds 5 }; "all-$(1+1)"');
    await until(() => app.text(id).includes('n20.'), 'the first output');
    await app.sessions.detachAll();
    const next = await app.restart();
    await until(() => next.text(id).includes('all-2'), 'the end');
    const seen = [...(next.of('session:reattached', id)[0].screen + next.text(id)).matchAll(/n(\d+)\./g)].map(m => Number(m[1]));
    const unique = new Set(seen);
    assert.deepEqual(Array.from({ length: 400 }, (_, i) => i + 1).filter(n => !unique.has(n)), []);
  });

  test('a session that ended while the app was closed can be resumed, and its baseline is deleted', async t => {
    const dir = tempDir(t, 'data');
    const app = open(t, dir);
    const [{ id }, { id: other }] = [await start(app, tempDir(t), 'Start-Sleep 2; exit'), await start(app, tempDir(t))];
    await app.sessions.detachAll();
    await new Promise(resolve => setTimeout(resolve, 4000));
    const next = await app.restart();
    assert.deepEqual([next.sessions.get(id), next.sessions.previous().map(p => p.id)], [undefined, [id]]);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'trackers')), [other]);
  });

  test('a session whose baseline is lost is still listed, and says so', async t => {
    const dir = tempDir(t, 'data');
    const root = tempRepo(t);
    const app = open(t, dir);
    const { id } = await start(app, root);
    await app.sessions.detachAll();
    write(dir, `trackers/${id}/base.json`, '{ broken');
    write(dir, 'sessions.json', '[]');
    const next = await app.restart();
    assert.equal(next.of('session:reattached', id)[0].info.trackedFromRestart, true);
    write(root, 'new.txt', 'x');
    await until(() => next.changes(id)?.includes('A new.txt'), 'later changes');
  });

  test('a session that ran on is listed even if the list cannot be saved', async t => {
    const dir = tempDir(t, 'data');
    const app = open(t, dir);
    const { id } = await start(app, tempDir(t));
    await app.sessions.detachAll();
    const blocker = path.join(dir, 'sessions.json.new'); // a folder in the place of the file that a save writes first
    fs.mkdirSync(blocker);
    const next = await app.restart();
    assert.equal(next.of('session:reattached', id).length, 1);
    next.sessions.get(id).write('echo typed-$(3+4)\r');
    await until(() => next.text(id).includes('typed-7'), 'an answer to typing');
    fs.rmdirSync(blocker);
    next.sessions.get(id).rename('My work');
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'sessions.json'), 'utf8'))[0].name, 'My work');
  });
});
