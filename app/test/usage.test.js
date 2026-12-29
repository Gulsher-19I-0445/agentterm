const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { AGENTS } = require('../lib/agents');
const { combineUsage } = require('../lib/usage');
const { tempDir, write } = require('./helpers');

const records = (id, home) => AGENTS.find(a => a.id === id).records({ home, vars: {}, toNative: p => p });
const lines = entries => entries.map(e => `${JSON.stringify(e)}\n`).join('');

// As Claude Code 2.1.357 wrote them, without the fields that are not read.
const reply = (id, usage, more = {}) => ({ type: 'assistant', isSidechain: false, message: { id, model: 'claude-opus-5-6', usage }, ...more });
const USAGE = { input_tokens: 1200, cache_creation_input_tokens: 300, cache_read_input_tokens: 5000, output_tokens: 42 };

// As Copilot CLI 1.0.129 wrote them.
const call = (usageId, interactionType, inputTokens) => ({ type: 'session.usage_record', data: { usage: { accounting: { usageId }, inputTokens, outputTokens: 42, cacheReadTokens: 5000, cacheWriteTokens: 300, maxPromptTokens: 128000, interactionType } } });

test('Claude Code: replies count once, subagents count, and only the conversation fills the context', async t => {
  const home = tempDir(t);
  const file = write(home, '.claude/projects/p/talk.jsonl', lines([
    { type: 'user', message: { content: 'say "assistant" and "usage"' } },
    reply('m1', { ...USAGE, output_tokens: 1 }), reply('m1', USAGE),
    { type: 'assistant', message: { id: 'x', model: '<synthetic>', usage: {} } },
  ]));
  write(home, '.claude/projects/p/talk/subagents/agent-1.jsonl', lines([reply('m2', { ...USAGE, cache_read_input_tokens: 0 }, { isSidechain: true })]));
  const claude = records('claude', home);
  const usage = combineUsage([await claude.usage({ conversation: 'talk' })]);
  assert.deepEqual(usage, { source: `the replies in ${file}`, input: 8000, cached: 5000, output: 84, context: 6500, limit: null, premiumRequests: null });

  fs.appendFileSync(file, lines([reply('m3', USAGE)]));
  assert.equal(combineUsage([await claude.usage({ conversation: 'talk' })]).input, 14500);
  fs.appendFileSync(file, lines([reply('m4', { inputTokens: 5 })])); // a changed format
  assert.equal(combineUsage([await claude.usage({ conversation: 'talk' })]), null);
});

test('Copilot CLI: calls, context limit and premium requests', async t => {
  const home = tempDir(t);
  const file = write(home, '.copilot/session-state/talk/events.jsonl', lines([
    call('m1', 'conversation-agent', 6500), { type: 'session.usage_checkpoint', data: { totalPremiumRequests: 1 } },
    call('m2', 'conversation-subagent', 9000), { type: 'session.usage_checkpoint', data: { totalPremiumRequests: 2.5 } },
  ]));
  const copilot = records('copilot', home);
  assert.deepEqual(combineUsage([await copilot.usage({ id: 'talk' })]),
    { source: `the usage events in ${file}`, input: 15500, cached: 10000, output: 84, context: 6500, limit: 128000, premiumRequests: 2.5 });
});

test('a line that cannot be read removes the figures, but one still being written does not', async t => {
  const agents = {
    claude: { file: '.claude/projects/p/talk.jsonl', run: { conversation: 'talk' }, entry: reply('m1', USAGE), next: reply('m2', USAGE) },
    subagent: { agent: 'claude', file: '.claude/projects/p/talk/subagents/agent-1.jsonl', run: { conversation: 'talk' }, entry: reply('m1', USAGE), next: reply('m2', USAGE) },
    copilot: { file: '.copilot/session-state/talk/events.jsonl', run: { id: 'talk' }, entry: call('m1', 'conversation-agent', 6500), next: call('m2', 'conversation-agent', 6500) },
  };
  for (const [name, { agent = name, file: rel, run, entry, next }] of Object.entries(agents)) {
    const text = JSON.stringify(next);
    // Cut late, the line still says what it is. Cut early, nothing shows that it was a model call.
    for (const [cut, torn] of [['late', text.slice(0, -5)], ['early', text.slice(0, 8)]]) {
      await t.test(`${name}, cut ${cut}`, async t => {
        const home = tempDir(t);
        write(home, '.claude/projects/p/talk.jsonl', '');
        const file = write(home, rel, `${lines([entry])}\n\r\n${torn}`);
        const source = records(agent, home);
        const input = async () => combineUsage([await source.usage(run)])?.input ?? null;
        assert.equal(await input(), 6500);
        fs.appendFileSync(file, '\n');
        assert.equal(await input(), null);
        fs.appendFileSync(file, lines([next]));
        assert.equal(await input(), null, 'the missing call stays missing');
      });
    }
  }
});

test('a session adds up its conversations, and has no figure when one cannot be read', () => {
  const part = { source: 's', isReadable: true, calls: 1, input: 10, cached: 5, output: 1, context: 10, limit: 100, premiumRequests: 1 };
  const last = { ...part, source: 'last', context: 20 };
  assert.deepEqual(combineUsage([part, last]), { source: 'last', input: 20, cached: 10, output: 2, context: 20, limit: 100, premiumRequests: 2 });
  assert.equal(combineUsage([part, { source: 'last', isReadable: false, calls: 0 }]), null);
  assert.equal(combineUsage([]), null);
});
