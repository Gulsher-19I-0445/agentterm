const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const path = require('path');
const { findLinks } = require('../lib/links');
const { windowsToWsl, wslToWindows, gitBashToWindows, nativeCandidates } = require('../lib/paths');
const { tempDir, write } = require('./helpers');

const windowsOnly = { skip: process.platform !== 'win32' };

test('path conversion', windowsOnly, () => {
  assert.equal(windowsToWsl('C:\\Users\\a b\\x.md'), '/mnt/c/Users/a b/x.md');
  assert.equal(windowsToWsl('D:\\'), '/mnt/d/');
  assert.equal(windowsToWsl('\\\\wsl.localhost\\Ubuntu\\home\\me'), '/home/me');
  assert.equal(windowsToWsl('\\\\wsl$\\Ubuntu'), '/');
  assert.equal(wslToWindows('/mnt/c/Users/a b/x.md', 'Ubuntu'), 'C:\\Users\\a b\\x.md');
  assert.equal(wslToWindows('/home/me/x.md', 'Ubuntu'), '\\\\wsl.localhost\\Ubuntu\\home\\me\\x.md');
  assert.equal(gitBashToWindows('/c/work/x.md'), 'C:\\work\\x.md');
  assert.equal(gitBashToWindows('/tmp/x'), path.join(os.tmpdir(), 'x'));
  assert.equal(gitBashToWindows('/usr/bin/x'), null);
});

test('printed network paths are never looked up', windowsOnly, () => {
  for (const p of ['\\\\evil\\share\\x.md', '//evil/share/x.md', '/\\evil\\share\\x', '\\\\?\\UNC\\evil\\share\\x', '\\\\wsl.localhost.evil\\share\\x']) {
    assert.deepEqual(nativeCandidates(p, { shell: { kind: 'powershell' }, bases: ['C:\\work'] }), [], p);
  }
});

test('finds files and URLs in terminal output', windowsOnly, async t => {
  const root = tempDir(t, 'my project');
  for (const f of ['src/app.js', 'docs/my plan.md', 'README.md', 'a(1).txt']) write(root, f, 'x');
  const forward = root.split('\\').join('/');
  const found = async (line, shell = { kind: 'powershell' }) => (await findLinks(line, { shell, bases: [root] }))
    .map(l => (l.type === 'url' ? l.url : [path.relative(root, l.path).split('\\').join('/'), l.line, l.col, line.slice(l.start, l.end)]));

  assert.deepEqual(await found('  at src/app.js:12:3'), [['src/app.js', 12, 3, 'src/app.js:12:3']]);
  assert.deepEqual(await found('src\\app.js(7,2): error'), [['src/app.js', 7, 2, 'src\\app.js(7,2)']]);
  assert.deepEqual(await found('Wrote README.md.'), [['README.md', null, null, 'README.md']]);
  assert.deepEqual(await found('see (./src/app.js)'), [['src/app.js', null, null, './src/app.js']]);
  assert.deepEqual(await found('open "docs/my plan.md" now'), [['docs/my plan.md', null, null, 'docs/my plan.md']]);
  assert.deepEqual(await found('Saved docs/my plan.md and left'), [['docs/my plan.md', null, null, 'docs/my plan.md']]);
  assert.deepEqual(await found(`${root}\\src\\app.js:5`), [['src/app.js', 5, null, `${root}\\src\\app.js:5`]]);
  assert.deepEqual(await found(`Created ${forward}/docs/my plan.md`), [['docs/my plan.md', null, null, `${forward}/docs/my plan.md`]]);
  assert.deepEqual(await found('missing.md src/ word 1.2'), []);
  assert.deepEqual(await found('README.md and src/app.js:1'), [['README.md', null, null, 'README.md'], ['src/app.js', 1, null, 'src/app.js:1']]);
  assert.deepEqual(await found('Docs: https://example.com/a?b=1, (http://x.dev/y)'), ['https://example.com/a?b=1', 'http://x.dev/y']);
  assert.deepEqual(await found('(https://en.wikipedia.org/wiki/C_(language))'), ['https://en.wikipedia.org/wiki/C_(language)']);

  assert.deepEqual(await found(`${windowsToWsl(root)}/src/app.js:3`, { kind: 'wsl', distro: 'Ubuntu' }), [['src/app.js', 3, null, `${windowsToWsl(root)}/src/app.js:3`]]);
  const bash = `/${forward[0].toLowerCase()}${forward.slice(2)}/src/app.js`;
  assert.deepEqual(await found(bash, { kind: 'gitbash' }), [['src/app.js', null, null, bash]]);
});

test('a huge line of output does not freeze the app', async () => {
  const started = process.cpuUsage(); // clock time would fail on a busy machine
  for (const line of ['.'.repeat(200000) + 'x', `https://x${'.'.repeat(200000)}/`, 'a/b '.repeat(50000), ':1'.repeat(100000)]) {
    await findLinks(line, { shell: { kind: 'powershell' }, bases: [os.tmpdir()] });
  }
  const { user, system } = process.cpuUsage(started);
  assert.ok(user + system < 5e6, `${(user + system) / 1000} ms of CPU`);
});
