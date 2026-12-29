const test = require('node:test');
const assert = require('node:assert/strict');
const { StatusTracker } = require('../lib/status');
const { findAgent, isWaiting } = require('../lib/agents');

const sleep = ms => new Promise(r => setTimeout(r, ms));

function tracker(t, agentId = 'claude') {
  const s = new StatusTracker({ cols: 100, rows: 30, isWaiting: lines => isWaiting(findAgent(agentId), lines), onChange: () => {} });
  t.after(() => s.dispose());
  return s;
}
// Long enough for the parser and the screen check, and for busy to end when `quiet`.
async function after(s, data, { quiet = true } = {}) { s.output(data); await sleep(quiet ? 1400 : 450); return s.status; }

const CLAUDE_PERMISSION = '\x1b[2J\x1b[H Bash command\r\n   npm test\r\n Do you want to proceed?\r\n ❯ 1. Yes\r\n   2. No\r\n';
// Captured from Claude Code on 2026-12-22: this menu has no option numbers.
const CLAUDE_TRUST = '\x1b[2J\x1b[H Trust this folder?\r\n C:\\work\r\n Files here can run code without asking. Learn more\r\n ❯ No, exit\r\n   Yes, I trust this folder\r\n enter to confirm · esc to cancel\r\n';
const COPILOT_PERMISSION = '\x1b[2J\x1b[H│ Do you want to run this command?\r\n│ ❯ 1. Yes\r\n│   2. No, and tell Copilot what to do differently (Esc)\r\n';

test.describe('status', { concurrency: true }, () => {
  test('output means working, then quiet means idle', async t => {
    const s = tracker(t);
    assert.equal(await after(s, 'building', { quiet: false }), 'working');
    await sleep(1200);
    assert.equal(s.status, 'idle');
  });

  for (const [name, sequence] of Object.entries({
    'BEL': '\x07', 'OSC 9': '\x1b]9;Claude needs you\x07', 'OSC 99': '\x1b]99;i=1;Waiting\x1b\\', 'OSC 777': '\x1b]777;notify;Title;Body\x07',
  })) {
    test(`${name} means needs you until the user types`, async t => {
      const s = tracker(t);
      assert.equal(await after(s, sequence), 'needs-you');
      s.input('\x1b[I'); // focus report, not a key
      assert.equal(s.status, 'needs-you');
      s.input('y');
      assert.equal(s.status, 'idle');
    });
  }

  test('a sequence split across chunks is still recognised', async t => {
    const s = tracker(t);
    s.output('\x1b]77');
    assert.equal(await after(s, '7;notify;T;B\x1b\\'), 'needs-you');
  });

  test('look-alikes do not count', async t => {
    for (const sequence of ['\x1b]0;window title\x07', '\x1b]9;9;C:\\work\x07', '\x1b]99;i=1:p=?;\x1b\\', '\x1b]777;precmd\x07']) {
      assert.equal(await after(tracker(t), sequence), 'idle', JSON.stringify(sequence));
    }
  });

  test('a bell answering a key press is ignored', async t => {
    const s = tracker(t);
    s.input('\t');
    s.output('\x07');
    for (const end = Date.now() + 300; Date.now() < end;); // a busy machine parses it late
    await sleep(1400);
    assert.equal(s.status, 'idle');
  });

  test('OSC 9;4 progress: running, error, cleared', async t => {
    const s = tracker(t);
    assert.equal(await after(s, '\x1b]9;4;1;40\x07'), 'working');
    assert.equal(await after(s, '\x1b]9;4;2;40\x07'), 'error');
    assert.equal(await after(s, '\x1b]9;4;0\x07'), 'idle');
  });

  for (const [agent, screen] of [['claude', CLAUDE_PERMISSION], ['claude', CLAUDE_TRUST], ['copilot', COPILOT_PERMISSION]]) {
    test(`${agent}: a permission menu means needs you until it leaves the screen`, async t => {
      const s = tracker(t, agent);
      assert.equal(await after(s, screen, { quiet: false }), 'needs-you');
      s.input('\x1b[B');
      assert.equal(s.status, 'needs-you');
      assert.equal(await after(s, '\x1b[2J\x1b[HDone.\r\n❯ '), 'idle');
    });
  }

  test('generic yes/no prompts count for any program, only while unanswered', async t => {
    const s = tracker(t, 'shell');
    assert.equal(await after(s, 'Overwrite? [y/N] '), 'needs-you');
    assert.equal(await after(s, 'y\r\nok\r\n$ '), 'idle');
  });

  test('text in the agent\'s own input box is not a menu', async t => {
    assert.equal(await after(tracker(t), '● Do you want to keep the old API?\r\n❯ Try "fix lint errors"\r\n  ? for shortcuts\r\n'), 'idle');
    assert.equal(await after(tracker(t), '❯ 1. fix the login bug\r\n  2. add a test\r\n● On it.\r\n'), 'idle');
  });

  test('steady output after a notification means the agent moved on', async t => {
    const s = tracker(t);
    await after(s, '\x07', { quiet: false });
    for (let i = 0; i < 9; i++) { s.output('.'); await sleep(400); }
    assert.equal(s.status, 'working');
  });

  test('hook events override the heuristics until cleared', async t => {
    const s = tracker(t);
    s.hook('working');
    assert.equal(await after(s, CLAUDE_PERMISSION), 'working');
    s.hook('needs-you');
    assert.equal(s.status, 'needs-you');
    s.hook(null);
    assert.equal(s.status, 'needs-you'); // the menu is still on screen
  });

  test('exit code decides between exited and error', t => {
    const [ok, bad] = [tracker(t), tracker(t)];
    ok.exit(0); bad.exit(1);
    assert.deepEqual([ok.status, bad.status], ['exited', 'error']);
  });

  test('a resize repaint is not work', async t => {
    const s = tracker(t);
    s.resize(80, 20);
    assert.equal(await after(s, 'repaint', { quiet: false }), 'idle');
  });
});
