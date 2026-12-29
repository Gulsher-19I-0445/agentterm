const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { addWorktree } = require('../lib/git');
const { PullRequest } = require('../lib/pull-request');
const fakeGh = require('./fake-gh');
const { cleanup, tempDir, tempRepo, write, git, until } = require('./helpers');

const gh = fs.mkdtempSync(path.join(require('os').tmpdir(), 'agentterm-test-gh-'));
fakeGh.install(gh);
for (const role of ['AUTHOR', 'COMMITTER']) Object.assign(process.env, { [`GIT_${role}_NAME`]: 't', [`GIT_${role}_EMAIL`]: 't@t' });
test.after(() => fs.rmSync(gh, { recursive: true, force: true, maxRetries: 10 }));

function repoWithRemote(t) {
  const [root, remote] = [tempRepo(t), tempDir(t, 'remote.git')];
  git(remote, 'init', '-q', '--bare');
  git(root, 'remote', 'add', 'origin', remote);
  git(root, 'push', '-q', 'origin', 'main');
  return { root, remote };
}

function pullRequest(t, info, changes = []) {
  const published = [];
  const pr = new PullRequest({ info, changes: async () => changes, remember: () => {}, publish: found => published.push(found) });
  cleanup(t, () => pr.stop());
  return { pr, published };
}

test('a worktree is committed, pushed and opened as a pull request, and its checks are followed', async t => {
  const { root, remote } = repoWithRemote(t);
  const dir = path.join(path.dirname(root), 'tree');
  await addWorktree(root, dir, 'agent/x');
  write(dir, 'a.txt', 'changed\n');
  write(dir, 'new [1].txt', 'new\n');
  fs.rmSync(path.join(dir, 'b.txt'));
  const info = { root: dir, worktree: dir, baseBranch: 'main', name: 'Fix the login', named: true };
  const { pr, published } = pullRequest(t, info);

  const draft = await pr.draft();
  assert.deepEqual([draft.branch, draft.base, draft.title], ['agent/x', 'main', 'Fix the login']);
  assert.deepEqual(draft.files, [{ status: 'M', path: 'a.txt' }, { status: 'D', path: 'b.txt' }, { status: 'A', path: 'new [1].txt' }]);
  assert.match(draft.body, /`a\.txt` changed[^]*`b\.txt` deleted[^]*`new \[1\]\.txt` added/);

  fs.writeFileSync(path.join(gh, 'refuse'), '');
  write(dir, 'late.txt', 'written after the user looked\n');
  const form = { ...draft, title: 'Edited title', body: 'Edited — body', files: draft.files.map(f => f.path) };
  await assert.rejects(pr.create(form), /refused/);
  fs.rmSync(path.join(gh, 'refuse'));
  fs.writeFileSync(path.join(gh, 'checks.json'), JSON.stringify([{ name: 'build', bucket: 'fail' }, { name: 'lint', bucket: 'pending' }]));
  assert.deepEqual(await pr.create(form), { number: 7, url: 'https://github.com/someone/something/pull/7' });

  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(gh, 'created.json'), 'utf8')), { base: 'main', head: 'agent/x', title: 'Edited title', body: 'Edited — body' });
  assert.equal(git(remote, 'log', '--format=%s', 'main..agent/x').trim(), 'Edited title'); // once, although it was tried twice
  assert.deepEqual(git(remote, 'ls-tree', '--name-only', 'agent/x').trim().split('\n'), ['a.txt', 'new [1].txt']);
  assert.equal(git(dir, 'status', '--porcelain').trim(), '?? late.txt');
  await until(() => published.length, 'the checks');
  assert.deepEqual(published[0].checks, [{ name: 'build', bucket: 'fail' }, { name: 'lint', bucket: 'pending' }]);
  assert.equal(info.pullRequest.number, 7);
});

test('in a shared folder only the session\'s own changes are committed', async t => {
  const { root, remote } = repoWithRemote(t);
  git(root, 'switch', '-q', '-c', 'work');
  write(root, 'a.txt', 'the session\n');
  write(root, 'b.txt', 'the user, staged\n');
  git(root, 'add', 'b.txt');
  for (const name of ['c.txt', 'd.txt']) write(root, name, 'another session, perhaps\n');
  const { pr } = pullRequest(t, { root, worktree: null, name: 'work', named: false }, [{ path: 'a.txt', owner: 'own' }, { path: 'c.txt', owner: 'unclear' }, { path: 'd.txt', owner: 'others' }]);
  const draft = await pr.draft();
  assert.deepEqual([draft.files.map(f => f.path), draft.leftOut], [['a.txt'], ['c.txt']]);
  await pr.create({ ...draft, files: ['a.txt', 'b.txt', 'c.txt', 'd.txt'] });
  assert.equal(git(remote, 'diff', '--name-only', 'main', 'work').trim(), 'a.txt');
  assert.equal(git(root, 'status', '--porcelain').trim(), 'M  b.txt\n?? c.txt\n?? d.txt');
});

test('says why there can be no pull request', async t => {
  const { root } = repoWithRemote(t);
  const { pr } = pullRequest(t, { root, worktree: null, name: 'main', named: false });
  await assert.rejects(pr.draft(), /works on main itself/);
  git(root, 'switch', '-q', '-c', 'empty');
  await assert.rejects(pr.draft(), /nothing to put/);
  write(root, 'both.txt', 'x\n');
  const { pr: unclear } = pullRequest(t, { root, worktree: null, name: 'empty', named: false }, [{ path: 'both.txt', owner: 'unclear' }]);
  await assert.rejects(unclear.draft(), /nothing to put[^]*could be from another session[^]*both\.txt/);
  git(root, 'remote', 'remove', 'origin');
  await assert.rejects(pr.draft(), /no remote/);
});

test('a pull request without checks has none, which is not an error', async t => {
  fs.rmSync(path.join(gh, 'checks.json'), { force: true });
  const info = { root: tempRepo(t), pullRequest: { number: 7, url: 'https://github.com/someone/something/pull/7' } };
  const none = pullRequest(t, info);
  await until(() => none.published.length, 'the first check');
  assert.deepEqual(none.published[0].checks, []);
});
