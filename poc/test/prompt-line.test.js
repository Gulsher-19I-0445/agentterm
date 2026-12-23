const test = require('node:test');
const assert = require('node:assert/strict');
const { PromptLine, nameFromPrompt } = require('../lib/prompt-line');

const typed = (...inputs) => { const line = new PromptLine(); return inputs.map(data => line.input(data)).filter(Boolean); };

test.describe('submitted prompts', () => {
  test('typing, corrections and Enter', () => {
    assert.deepEqual(typed(...'fix the bugg', '\x7f', '\r'), ['fix the bug']);
    assert.deepEqual(typed('wrong', '\x15', 'right one', '\x17', 'two', '\r'), ['right two']);
    assert.deepEqual(typed('never sent', '\x03', '\r'), []);
    assert.deepEqual(typed('naïve 🎉x', '\x7f', '\r'), ['naïve 🎉']);
  });

  test('a pasted or multi-line prompt is one prompt', () => {
    assert.deepEqual(typed('\x1b[200~first\r\nsecond\x1b[201~', '\r'), ['first second']);
    assert.deepEqual(typed('one', '\x1b\r', 'two', '\\\r', 'three', '\r'), ['one two three']);
  });

  test('arrow keys, focus and query replies are not text', () => {
    assert.deepEqual(typed('\x1b[I', '\x1b[?1;2c', '\x1b]11;rgb:1f/1f/1f\x1b\\', '\x1b[<0;10;5M', 'a', '\x1b[D', '\x1bOC', 'b', '\r'), ['ab']);
  });

  test('a long prompt makes a short name', () => {
    assert.equal(nameFromPrompt('Fix the login bug'), 'Fix the login bug');
    const name = nameFromPrompt('Refactor the session tracker so that it no longer polls');
    assert.ok(name.length <= 40 && name.endsWith('…') && name.startsWith('Refactor the session tracker'), name);
  });
});
