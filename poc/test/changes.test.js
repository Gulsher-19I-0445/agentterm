const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const path = require('path');
const { trackGit, trackSnapshot, Ownership } = require('../lib/changes');
const { addWorktree } = require('../lib/git');
const { cleanup, tempDir, tempRepo, write, git } = require('./helpers');

const list = async tracker => (await tracker.changes()).map(c => `${c.status} ${c.path}`);
async function tracked(t, promise) { const tracker = await promise; cleanup(t, () => tracker.dispose()); return tracker; }

test('shared git folder: only edits made after the start are listed', async t => {
  const root = tempRepo(t, { 'a.txt': 'one\n', 'b.txt': 'two\n', 'gone.txt': 'x\n', 'c.txt': 'c\n' });
  write(root, 'a.txt', 'edited before\n');
  write(root, 'untracked before.txt', 'mine\n');
  write(root, 'staged.txt', 'staged\n');
  git(root, 'add', 'staged.txt');
  fs.rmSync(path.join(root, 'gone.txt'));
  const tracker = await tracked(t, trackGit(root));
  assert.deepEqual(await list(tracker), []);

  write(root, 'b.txt', 'agent\n');
  write(root, 'new/file.txt', 'agent\n');
  fs.rmSync(path.join(root, 'c.txt'));
  assert.deepEqual(await list(tracker), ['M b.txt', 'D c.txt', 'A new/file.txt']);
});

test('a later edit to an already edited file is diffed against the earlier edit', async t => {
  const root = tempRepo(t);
  write(root, 'a.txt', 'edited before\n');
  const tracker = await tracked(t, trackGit(root));
  write(root, 'a.txt', 'edited before\nagent\n');
  assert.deepEqual(await list(tracker), ['M a.txt']);
  assert.equal((await tracker.original('a.txt')).content.toString(), 'edited before\n');
});

test('committing or staging does not add, hide or blame anything', async t => {
  const root = tempRepo(t);
  write(root, 'before.txt', 'mine\n');
  const tracker = await tracked(t, trackGit(root));
  write(root, 'agent.txt', 'agent\n');
  git(root, 'add', '-A');
  assert.deepEqual(await list(tracker), ['A agent.txt']);
  git(root, 'commit', '-q', '-m', 'all');
  assert.deepEqual(await list(tracker), ['A agent.txt']);
});

test('rewriting a file with the same content is not a change', async t => {
  const root = tempRepo(t);
  write(root, 'before.txt', 'mine\n');
  const tracker = await tracked(t, trackGit(root));
  write(root, 'before.txt', 'mine\n');
  write(root, 'a.txt', 'one\n');
  assert.deepEqual(await list(tracker), []);
});

test('tracking leaves the user\'s index, stash and object store alone', async t => {
  const root = tempRepo(t);
  write(root, 'a.txt', 'edited\n');
  write(root, 'new.txt', 'unique content\n');
  const state = () => [git(root, 'status', '--porcelain'), git(root, 'stash', 'list'), git(root, 'count-objects')];
  const before = state();
  const tracker = await tracked(t, trackGit(root));
  await tracker.changes();
  assert.deepEqual(state(), before);
});

test('works during a merge conflict, before the first commit, and beside a nested repo', async t => {
  const root = tempRepo(t);
  git(root, 'checkout', '-q', '-b', 'other');
  write(root, 'a.txt', 'theirs\n'); git(root, 'commit', '-qam', 'theirs');
  git(root, 'checkout', '-q', 'main');
  write(root, 'a.txt', 'ours\n'); git(root, 'commit', '-qam', 'ours');
  assert.throws(() => git(root, 'merge', 'other'));
  const conflicted = await tracked(t, trackGit(root));
  assert.deepEqual(await list(conflicted), []);
  write(root, 'a.txt', 'resolved\n');
  assert.deepEqual(await list(conflicted), ['M a.txt']);

  const fresh = tempDir(t);
  git(fresh, 'init', '-q');
  write(fresh, 'before.txt', 'x\n');
  const tracker = await tracked(t, trackGit(fresh));
  fs.mkdirSync(path.join(fresh, 'nested'));
  git(path.join(fresh, 'nested'), 'init', '-q');
  write(fresh, 'nested/file.txt', 'x\n');
  write(fresh, 'agent.txt', 'x\n');
  assert.deepEqual(await list(tracker), ['A agent.txt']);
});

test('worktree mode: the main folder and other worktrees do not leak in', async t => {
  const root = tempRepo(t);
  write(root, 'a.txt', 'uncommitted in main\n');
  const dirs = ['one', 'two'].map(name => path.join(path.dirname(root), name));
  for (const dir of dirs) await addWorktree(root, dir, `agent/${path.basename(dir)}`);
  const [one, two] = await Promise.all(dirs.map(dir => tracked(t, trackGit(dir))));
  write(dirs[0], 'b.txt', 'from one\n');
  write(dirs[1], 'c.txt', 'from two\n');
  assert.deepEqual(await list(one), ['M b.txt']);
  assert.deepEqual(await list(two), ['A c.txt']);
});

test('non-git folder: compares content with the snapshot', async t => {
  const root = tempDir(t);
  write(root, 'keep.txt', 'same\n'); write(root, 'edit.txt', 'old\n'); write(root, 'drop.txt', 'x\n');
  write(root, 'node_modules/x.js', 'x');
  const tracker = await tracked(t, trackSnapshot(root));
  write(root, 'keep.txt', 'same\n');
  fs.utimesSync(path.join(root, 'keep.txt'), new Date(), new Date(Date.now() + 5000));
  write(root, 'edit.txt', 'new text\n'); write(root, 'add.txt', 'x\n'); write(root, 'node_modules/y.js', 'y');
  fs.rmSync(path.join(root, 'drop.txt'));
  assert.deepEqual(await list(tracker), ['A add.txt', 'D drop.txt', 'M edit.txt']);
  assert.equal((await tracker.original('edit.txt')).content.toString(), 'old\n');
});

test('non-git folder past the limit: old files are never called added', async t => {
  const root = tempDir(t);
  for (const name of ['a', 'b', 'c', 'd']) write(root, name, name);
  await new Promise(r => setTimeout(r, 30));
  const tracker = await tracked(t, trackSnapshot(root, undefined, { limit: 2 }));
  assert.equal(tracker.truncated, true);
  fs.rmSync(path.join(root, 'a'));
  assert.deepEqual(await list(tracker), ['D a']);
});

test('ownership: credits the active session and never hides a possible own change', () => {
  const o = new Ownership();
  o.written('theirs', { active: false, othersActive: true });
  o.written('both', { active: true, othersActive: true });
  o.written('user', { active: false, othersActive: false });
  o.written('mine', { active: true, othersActive: false });
  o.written('mine', { active: false, othersActive: true });
  assert.deepEqual(['theirs', 'both', 'user', 'mine'].map(f => o.of(f)), ['others', 'unclear', 'own', 'own']);
  o.written('theirs', { active: true, othersActive: true });
  assert.equal(o.of('theirs'), 'unclear');
  for (const file of ['theirs', 'both']) o.written(file, { active: true, othersActive: false });
  assert.deepEqual(['theirs', 'both'].map(f => o.of(f)), ['own', 'own']);
});

test('ownership: a change nobody saw is unclear, unless it was settled before', () => {
  const before = new Ownership();
  before.written('mine', { active: true, othersActive: false });
  before.written('theirs', { active: false, othersActive: true });
  const o = new Ownership(JSON.parse(JSON.stringify(before)));
  for (const file of ['mine', 'theirs', 'new']) o.unseen(file);
  assert.deepEqual(['mine', 'theirs', 'new'].map(f => o.of(f)), ['own', 'others', 'unclear']);
  assert.equal(new Ownership({ mine: ['x'], others: ['y'] }).of('y'), 'own'); // saved by an earlier version
});

const folderSize = dir => fs.readdirSync(dir, { recursive: true, withFileTypes: true })
  .reduce((n, e) => n + (e.isFile() ? fs.statSync(path.join(e.parentPath, e.name)).size : 0), 0);

test('large files are tracked without being copied', async t => {
  const root = tempRepo(t);
  const big = c => crypto.randomBytes(3 * 1024 * 1024).fill(c, 0, 10);
  write(root, 'before.bin', big('a')); write(root, 'drop.bin', big('a')); write(root, 'shrink.bin', big('a'));
  const temps = () => fs.readdirSync(os.tmpdir()).filter(n => /^agentterm-\w{6}$/.test(n));
  const earlier = new Set(temps());
  const tracker = await tracked(t, trackGit(root));
  assert.deepEqual(await list(tracker), []);
  write(root, 'before.bin', big('b')); write(root, 'new.bin', big('b')); write(root, 'a.txt', big('b')); write(root, 'shrink.bin', 'small');
  fs.rmSync(path.join(root, 'drop.bin'));
  assert.deepEqual(await list(tracker), ['M a.txt', 'M before.bin', 'D drop.bin', 'A new.bin', 'M shrink.bin']);
  assert.equal((await tracker.original('before.bin')).tooLarge, true);
  for (const name of temps().filter(n => !earlier.has(n))) assert.ok(folderSize(path.join(os.tmpdir(), name)) < 1024 * 1024, name);
});

test('a file locked at the start is not blamed on the agent once released', { skip: process.platform !== 'win32' }, async t => {
  const root = tempRepo(t);
  const file = write(root, 'mine.db', 'data');
  const locker = spawn('powershell.exe', ['-NoProfile', '-Command', `$f=[IO.File]::Open('${file}','Open','ReadWrite','None'); 'locked'; [Console]::ReadLine(); $f.Close()`]);
  await new Promise(resolve => locker.stdout.once('data', resolve));
  const tracker = await tracked(t, trackGit(root));
  assert.deepEqual(await list(tracker), []);
  const released = new Promise(resolve => locker.once('exit', resolve));
  locker.stdin.end('\n');
  await released;
  assert.deepEqual(await list(tracker), []);
  write(root, 'mine.db', 'data and more');
  assert.deepEqual(await list(tracker), ['M mine.db']);
});

test('strict line-ending settings do not stop tracking, and a broken filter gives a short error', async t => {
  const root = tempRepo(t);
  git(root, 'config', 'core.autocrlf', 'true'); git(root, 'config', 'core.safecrlf', 'true');
  write(root, 'lf.txt', 'x\n');
  assert.deepEqual(await list(await tracked(t, trackGit(root))), []);
  git(root, 'config', 'filter.bad.clean', 'false'); git(root, 'config', 'filter.bad.required', 'true');
  write(root, '.gitattributes', '*.bad filter=bad\n'); write(root, 'x.bad', 'x');
  await assert.rejects(trackGit(root), /^Error: Git cannot read the files in this repo: .{1,120}$/);
});

test('closing during a check leaves no temp folder', async t => {
  const root = tempRepo(t);
  const temps = () => fs.readdirSync(os.tmpdir()).filter(n => /^agentterm-\w{6}$/.test(n));
  const earlier = new Set(temps());
  const trackers = await Promise.all(Array.from({ length: 5 }, () => trackGit(root)));
  await Promise.all(trackers.map((tracker, i) => {
    const check = tracker.changes();
    return Promise.all([check, new Promise(r => setTimeout(r, i * 30)).then(() => tracker.dispose())]);
  }));
  const left = temps().filter(n => !earlier.has(n));
  assert.deepEqual(left, []);
});
