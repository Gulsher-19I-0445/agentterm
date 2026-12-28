const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { Groups } = require('../lib/groups');
const { JsonFile } = require('../lib/json-file');
const { SessionStore } = require('../lib/session-store');
const { Settings } = require('../lib/settings');
const { tempDir, write } = require('./helpers');

// Like a file another program holds: it can be neither read nor renamed. `isHeld` is asked at each attempt.
function hold(t, file, isHeld) {
  for (const name of ['readFileSync', 'renameSync']) {
    const real = fs[name];
    t.mock.method(fs, name, (...args) => {
      if (args.includes(file) && isHeld()) throw Object.assign(new Error(`EBUSY: resource busy or locked, ${name}`), { code: 'EBUSY' });
      return real(...args);
    });
  }
}
const text = file => fs.readFileSync(file, 'utf8');

test('a file held for a moment is still read', t => {
  const file = write(tempDir(t), 'a.json', '[1]');
  let tries = 0;
  hold(t, file, () => ++tries <= 3);
  assert.deepEqual(new JsonFile(file).read(), [1]);
});

test('a file held for longer is left alone, and set aside by the first write after that', t => {
  const file = write(tempDir(t), 'a.json', '[1]');
  let held = true;
  hold(t, file, () => held);
  const json = new JsonFile(file);
  assert.equal(json.read(), undefined);
  assert.throws(() => json.write([2]), /EBUSY/);
  held = false;
  assert.equal(text(file), '[1]');
  json.write([2]);
  json.write([3]);
  assert.deepEqual([JSON.parse(text(file)), text(`${file}.unreadable`)], [[3], '[1]']);
});

test('the app can start while its files are held', t => {
  const dir = tempDir(t);
  const files = ['sessions.json', 'groups.json', 'settings.json'].map(name => write(dir, name, '[]'));
  for (const file of files) hold(t, file, () => true);
  assert.deepEqual(new SessionStore(files[0]).list(), []);
  assert.deepEqual(new Groups(files[1], () => {}).list(), []);
  assert.equal(new Settings(files[2]).all().keepAgentsRunning, false);
});
