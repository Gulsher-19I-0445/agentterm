const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { Groups } = require('../lib/groups');
const { Sessions } = require('../lib/sessions');
const { detectShells } = require('../lib/shells');
const { cleanup, tempDir, tempRepo, write } = require('./helpers');

const members = groups => groups.list().map(g => [g.name, g.sessions]);

test('a session is in one group at most, and groups are kept', t => {
  const file = path.join(tempDir(t), 'groups.json');
  const published = [];
  const groups = new Groups(file, list => published.push(list));
  const [build, review] = [groups.create('C:\\repo', 'Build'), groups.create('C:\\repo', 'Review')];
  groups.add(build.id, 's1');
  groups.add(build.id, 's2');
  groups.add(review.id, 's1');
  assert.deepEqual(members(groups), [['Build', ['s2']], ['Review', ['s1']]]);
  groups.replace('s1', 's3');
  groups.takeOut('s2');
  groups.rename(review.id, 'Second look');
  assert.deepEqual(published.at(-1), groups.list());

  const next = new Groups(file, () => {});
  assert.deepEqual(members(next), [['Build', []], ['Second look', ['s3']]]);
  next.remove(build.id);
  assert.deepEqual(members(new Groups(file, () => {})), [['Second look', ['s3']]]);
  assert.throws(() => next.add(build.id, 's3'), /no longer exists/);
  assert.deepEqual(members(next), [['Second look', ['s3']]]);
});

test('an unreadable list of groups is set aside, not lost', t => {
  const dir = tempDir(t);
  write(dir, 'groups.json', '[{');
  assert.deepEqual(new Groups(path.join(dir, 'groups.json'), () => {}).list(), []);
  assert.equal(fs.readFileSync(path.join(dir, 'groups.json.unreadable'), 'utf8'), '[{');
});

// Stands for the PTY host. Its programs are only a list: real shells for every test here would slow down the other files.
function fakeHost() {
  const programs = new Map(); // id -> what a new client is told
  const connect = () => ({
    running: [...programs.values()], on() {}, keepRunning() {}, resize() {}, write() {}, close: async () => {},
    spawn: async ({ id, info }) => { programs.set(id, { id, pid: 1, info }); },
    kill: id => programs.delete(id),
  });
  return { ids: () => [...programs.keys()], openHost: async () => connect(), findHost: async () => (programs.size ? connect() : null) };
}

// One run of the app on a data folder. A second one with the same host stands for the next start.
function open(t, dir, host = fakeHost()) {
  const sessions = new Sessions({ ...host, dataDir: dir, send: () => {} });
  cleanup(t, () => sessions.closeAll());
  const start = async (folder, isolate = false) => sessions.create({ agentId: 'shell', command: '', folder, isolate, shell: (await detectShells())[0] });
  return { sessions, start, host, members: () => members(sessions.groups) };
}

test.describe('groups of sessions', { concurrency: true }, () => {
  test('a session in another one\'s worktree joins its group, and returns there when it is resumed', async t => {
    const [dir, repo] = [tempDir(t, 'data'), tempRepo(t, { 'src/a.txt': 'one\n' })];
    const { sessions, start, members } = open(t, dir);
    const implementer = await start(repo, true);
    const reviewer = await start(implementer.worktree);
    const inside = await start(path.join(implementer.worktree, 'src'));
    assert.deepEqual([reviewer.project, inside.project, reviewer.branch], [repo, repo, implementer.branch]);
    const group = sessions.groups.create(implementer.project, 'Login');
    for (const { id } of [reviewer, inside]) sessions.moveToGroup(id, group.id);
    await sessions.close(implementer.id);
    sessions.forget(implementer.id);
    assert.equal((await start(implementer.worktree)).project, repo, 'a reviewer after the implementer is gone');
    await sessions.close(reviewer.id);
    const resumed = await sessions.resume(reviewer.id, reviewer.shell);
    assert.deepEqual([resumed.project, resumed.root], [repo, implementer.worktree]);
    assert.deepEqual(members(), [['Login', [resumed.id, inside.id]]]);
  });

  test('a resume that cannot save the group starts no agent, and can be tried again', async t => {
    const [dir, folder] = [tempDir(t, 'data'), tempDir(t)];
    const { sessions, start, host, members } = open(t, dir);
    const [old, other] = [await start(folder), await start(folder)];
    const group = sessions.groups.create(old.project, 'Build');
    for (const { id } of [old, other]) sessions.moveToGroup(id, group.id);
    await sessions.close(old.id);
    const inTheWay = path.join(dir, 'groups.json.new');
    fs.mkdirSync(inTheWay);
    await assert.rejects(sessions.resume(old.id, old.shell));
    assert.deepEqual([host.ids(), sessions.previous().map(p => p.id), members()], [[other.id], [old.id], [['Build', [old.id, other.id]]]]);
    fs.rmdirSync(inTheWay);
    const info = await sessions.resume(old.id, old.shell);
    assert.deepEqual(members(), [['Build', [info.id, other.id]]]);
  });

  test('a group ends with its last open session, and an empty one with its project\'s last', async t => {
    const [dir, folder] = [tempDir(t, 'data'), tempDir(t)];
    const { sessions, start, members } = open(t, dir);
    const [a, b, c] = [await start(folder), await start(folder), await start(folder)];
    const group = sessions.groups.create(a.project, 'Build');
    sessions.groups.create(a.project, 'Review');
    for (const { id } of [a, b]) sessions.moveToGroup(id, group.id);
    await sessions.close(a.id);
    assert.deepEqual(members(), [['Build', [a.id, b.id]], ['Review', []]]);
    await sessions.close(b.id);
    assert.deepEqual(members(), [['Review', []]]);
    await sessions.close(c.id);
    assert.deepEqual(members(), []);
  });

  test('after a restart, only groups whose agents ran on are left', async t => {
    const [dir, folder] = [tempDir(t, 'data'), tempDir(t)];
    const before = open(t, dir);
    const running = await before.start(folder);
    const [build, review] = ['Build', 'Review'].map(name => before.sessions.groups.create(running.project, name));
    before.sessions.moveToGroup(running.id, build.id);
    before.sessions.groups.add(review.id, 'ended-meanwhile');
    await before.sessions.detachAll();

    const after = open(t, dir, before.host);
    await after.sessions.reattach();
    assert.deepEqual(after.members(), [['Build', [running.id]]]);
    await after.sessions.closeAll();
    assert.deepEqual(open(t, dir).members(), []);
  });

  test('a group takes only sessions of its own project, and removing it leaves them running', async t => {
    const [dir, repo, folder] = [tempDir(t, 'data'), tempRepo(t), tempDir(t)];
    const { sessions, start, host, members } = open(t, dir);
    const [here, elsewhere] = [await start(repo), await start(folder)];
    const group = sessions.groups.create(here.project, 'Build');
    sessions.moveToGroup(here.id, group.id);
    assert.throws(() => sessions.moveToGroup(elsewhere.id, group.id), /own project/);
    assert.deepEqual(members(), [['Build', [here.id]]]);
    sessions.groups.remove(group.id);
    assert.deepEqual([host.ids(), sessions.get(here.id).isRunning], [[here.id, elsewhere.id], true]);
  });
});
