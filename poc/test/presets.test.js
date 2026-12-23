const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { Presets } = require('../lib/presets');
const { tempDir, write } = require('./helpers');

const plan = { name: 'Plan', agent: 'claude', command: 'claude --permission-mode plan', shell: 'gitbash', folder: '', isolate: true };
const names = presets => presets.list().map(p => p.name);

test.describe('presets', () => {
  test('are kept in the file and edited in place', t => {
    const file = path.join(tempDir(t), 'presets.json');
    assert.deepEqual(new Presets(file).list(), []);
    new Presets(file).save(plan);
    new Presets(file).save({ ...plan, name: 'Fast' });
    new Presets(file).save({ ...plan, name: 'Planner', shell: 'wsl' }, 'Plan');
    assert.deepEqual(new Presets(file).list(), [{ ...plan, name: 'Planner', shell: 'wsl' }, { ...plan, name: 'Fast' }]);
    new Presets(file).remove('Planner');
    assert.deepEqual(names(new Presets(file)), ['Fast']);
  });

  test('need a name of their own', t => {
    const presets = new Presets(path.join(tempDir(t), 'presets.json'));
    presets.save(plan);
    presets.save({ ...plan, name: 'Fast' });
    assert.throws(() => presets.save({ ...plan, name: '' }), /name/);
    assert.throws(() => presets.save(plan), /already/);
    assert.throws(() => presets.save(plan, 'Fast'), /already/);
    assert.deepEqual(names(presets), ['Plan', 'Fast']);
  });

  test('a file with a mistake is reported and never overwritten', t => {
    const dir = tempDir(t);
    for (const text of ['[{ "name": "Plan", ', '{}', '[{ "name": "Plan" }]']) {
      const presets = new Presets(write(dir, 'presets.json', text));
      assert.throws(() => presets.list(), /presets\.json/);
      assert.throws(() => presets.save(plan));
      assert.throws(() => presets.remove('Plan'));
      assert.equal(fs.readFileSync(path.join(dir, 'presets.json'), 'utf8'), text);
    }
  });
});
