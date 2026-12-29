const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { Settings } = require('../lib/settings');
const { tempDir, write } = require('./helpers');

test('agents end with the app unless the user chose otherwise, and the choice is remembered', t => {
  const file = path.join(tempDir(t), 'settings.json');
  const settings = new Settings(file);
  assert.equal(settings.all().keepAgentsRunning, false);
  settings.set('keepAgentsRunning', true);
  assert.equal(new Settings(file).all().keepAgentsRunning, true);
  assert.throws(() => settings.set('keepAgentsRunning', 'yes'));
  assert.throws(() => settings.set('unknown', true));
});

test('a file with a mistake falls back to the default, and is kept', t => {
  const dir = tempDir(t);
  write(dir, 'settings.json', '{ "keepAgentsRunning": "false" }');
  assert.equal(new Settings(path.join(dir, 'settings.json')).all().keepAgentsRunning, false);
  write(dir, 'settings.json', '{ broken');
  assert.equal(new Settings(path.join(dir, 'settings.json')).all().keepAgentsRunning, false);
  assert.equal(fs.readFileSync(path.join(dir, 'settings.json.unreadable'), 'utf8'), '{ broken');
});
