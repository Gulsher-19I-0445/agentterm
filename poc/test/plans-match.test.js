const test = require('node:test');
const assert = require('node:assert/strict');
const processes = require('../lib/processes');
const { cleanup, tempDir, write, until } = require('./helpers');

let listings = [];
let looked = 0;
processes.parents = async () => new Map(listings[Math.min(looked++, listings.length - 1)]); // before plans.js takes it
const { Plans } = require('../lib/plans');

function follow(t, found) {
  [listings, looked] = [found, 0];
  process.env.CLAUDE_CONFIG_DIR = tempDir(t, 'claude');
  const folder = tempDir(t);
  write(process.env.CLAUDE_CONFIG_DIR, 'sessions/30.json', JSON.stringify({ pid: 30, sessionId: 'talk', cwd: folder, startedAt: Date.now() }));
  write(process.env.CLAUDE_CONFIG_DIR, 'projects/p/talk.jsonl', '{}\n');
  const talks = [];
  const shell = { kind: 'powershell' };
  const session = { id: 's', agentId: 'claude', cwd: folder, root: folder, startedAt: 0, lastInput: 0, pid: 10, shell };
  const plans = new Plans({ sessions: () => [session], publish: () => {}, used: () => {}, conversed: (_id, talk) => talks.push(talk.id) });
  cleanup(t, () => plans.stop());
  plans.watch(shell);
  return talks;
}

test('an agent whose parents were not listed at first still reaches its session', async t => {
  const talks = follow(t, [[], [[30, 20]], [[30, 20], [20, 10], [10, 1]]]);
  await until(() => talks.length, 'the conversation to be linked');
  assert.equal(talks[0], 'talk');
});

test('an agent from another terminal is not looked up forever', async t => {
  const talks = follow(t, [[[30, 5], [5, 1]]]);
  await until(() => looked === 5, 'the last lookup');
  await new Promise(resolve => setTimeout(resolve, 2500)); // two more checks
  assert.deepEqual([looked, talks], [5, []]);
});
