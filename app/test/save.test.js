const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { PtyHost } = require('../host/client');
const { Sessions } = require('../lib/sessions');
const { detectShells } = require('../lib/shells');
const { cleanup, tempDir, write } = require('./helpers');

test('saving never replaces a version the user has not seen', async t => {
  const [dir, folder] = [tempDir(t, 'data'), tempDir(t)];
  const sessions = new Sessions({ openHost: () => PtyHost.open(dir), findHost: () => PtyHost.find(dir), dataDir: dir, send: () => {} });
  cleanup(t, () => sessions.closeAll());
  const [shell] = await detectShells();
  const { id } = await sessions.create({ agentId: 'shell', command: '', folder, isolate: false, shell });
  const session = sessions.get(id);
  const file = write(folder, 'a.md', '\uFEFFone\r\ntwo\r\n');

  const { modified } = await session.file('a.md');
  assert.deepEqual(await session.save('a.md', modified.replace('two', '2'), modified), { conflict: false });
  assert.equal(fs.readFileSync(file, 'utf8'), '\uFEFFone\r\n2\r\n');
  assert.deepEqual(await session.save('a.md', 'x', modified), { conflict: true, disk: '\uFEFFone\r\n2\r\n' });
  fs.rmSync(file);
  assert.deepEqual(await session.save('a.md', 'x', modified), { conflict: true, disk: null });
  await session.save('a.md', 'again', null);
  assert.equal(fs.readFileSync(file, 'utf8'), 'again');

  fs.writeFileSync(path.join(folder, 'latin.md'), Buffer.from('caf\xe9', 'latin1'));
  assert.equal((await session.file('latin.md')).isUtf8, false);
});
