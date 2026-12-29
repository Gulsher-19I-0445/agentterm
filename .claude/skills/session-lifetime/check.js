#!/usr/bin/env node
// Checks that no agent runs where the user cannot see it. SKILL.md explains the result and what to do about it.
// Exit code: 0 holds, 1 broken, 2 covered code changed since the sync commit.

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { checkModel } = require('./model');
const { replay } = require('./replay');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const COVERED = ['app/main.js', 'app/lib/sessions.js', 'app/host/client.js', 'app/host/host.js', 'app/host/protocol.js'];
const ENDS = 'EndingEndsEveryAgent';
const WITH_APP = 'AgentsEndWithTheApp';
const STARTS = 'ClosedWindowStartsNothing';
const SHOWS = 'OpenWindowShowsEveryAgent';

// Each variant removes one thing the rules depend on, so a check that cannot fail is noticed.
const VARIANTS = [
  { name: 'create() does not refuse while all sessions end', constants: { RefusesWhenClosing: 'FALSE' }, rules: [ENDS], breaks: ENDS },
  { name: 'create() does not refuse while the window closes', constants: { RefusesWhenClosing: 'FALSE' }, rules: [STARTS], breaks: STARTS },
  { name: 'main.js does not wait for reattach()', constants: { ReattachesFirst: 'FALSE' }, breaks: SHOWS },
  { name: '#use does not list host.running', constants: { ListsRunning: 'FALSE' }, breaks: SHOWS },
  { name: 'dispose() does not kill the PTY', constants: { KillsOnClose: 'FALSE' }, breaks: SHOWS },
  { name: 'closeAll() does not close each session', constants: { ClosesEach: 'FALSE' }, breaks: ENDS },
  { name: 'the PTY host does not end what a crashed app left', constants: { EndsAbandoned: 'FALSE' }, breaks: WITH_APP },
  { name: 'a host that does not answer in time is taken for gone', constants: { WaitsForHost: 'FALSE' }, breaks: SHOWS },
  { name: 'no agent ever runs (the rules would hold for no reason)', rules: ['NoAgentEverRuns'], breaks: 'NoAgentEverRuns' },
];

async function mapLimit(items, limit, fn) {
  const results = [];
  let next = 0;
  await Promise.all(Array.from({ length: limit }, async () => { while (next < items.length) { const i = next++; results[i] = await fn(items[i]); } }));
  return results;
}

function changedSinceSync() {
  const [, commit] = /^Sync commit: `(\w+)`/m.exec(fs.readFileSync(path.join(__dirname, 'SKILL.md'), 'utf8'));
  const files = execFileSync('git', ['diff', '--name-only', commit, '--', ...COVERED], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  return { commit, files };
}

(async () => {
  const drift = changedSinceSync();
  await checkModel({ rules: ['NoAgentEverRuns'] }); // fetches TLC before the parallel runs need it
  const [[asIs, ...variants], replays] = await Promise.all([
    mapLimit([{}, ...VARIANTS], 4, checkModel),
    replay(),
  ]);

  let broken = false;
  const report = (ok, text) => { broken ||= !ok; console.log(`${ok ? 'ok    ' : 'BROKEN'} ${text}`); };

  console.log('Real code, one ordering each');
  for (const { name, holds } of replays) report(holds, name);

  console.log('\nModel, every ordering');
  report(!asIs.broken, asIs.broken ?? `all rules hold in all ${asIs.states} states`);
  asIs.steps.forEach((step, i) => console.log(`         ${i + 1}. ${step}`));
  VARIANTS.forEach(({ name, breaks }, i) => report(variants[i].broken === breaks, `breaks as it should when: ${name}`));

  if (drift.files.length) console.log(`\nCHANGED since sync commit ${drift.commit}: ${drift.files.join(', ')}\n       Compare the change with the coverage table in SKILL.md before you trust the model's result.`);
  process.exitCode = broken ? 1 : drift.files.length ? 2 : 0;
  console.log(`\nResult: ${['the property holds', 'BROKEN', 'covered code changed, so the model needs another look'][process.exitCode]}`);
})().catch(err => { console.error(err.message); process.exitCode = 1; });
