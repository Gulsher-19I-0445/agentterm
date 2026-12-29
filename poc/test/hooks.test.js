const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { PtyHost } = require('../host/client');
const { applyHooks, planHooks } = require('../lib/hook-setup');
const { HookServer } = require('../lib/hook-server');
const { Ownership } = require('../lib/changes');
const { Sessions } = require('../lib/sessions');
const { detectShells } = require('../lib/shells');
const { cleanup, tempDir, write, until } = require('./helpers');

const post = (address, agent, event, payload) => fetch(`${address}/${agent}/${event}`, { method: 'POST', body: JSON.stringify(payload) });

test('installing keeps the user\'s settings, and removing restores the file', t => {
  const dir = process.env.CLAUDE_CONFIG_DIR = tempDir(t);
  const mine = '{\n\t"model": "opus",\n\t"hooks": {\n\t\t"Stop": [\n\t\t\t{\n\t\t\t\t"hooks": [\n\t\t\t\t\t{\n\t\t\t\t\t\t"type": "command",\n\t\t\t\t\t\t"command": "say done"\n\t\t\t\t\t}\n\t\t\t\t]\n\t\t\t}\n\t\t]\n\t}\n}\n';
  const file = write(dir, 'settings.json', mine);
  const plan = planHooks('claude');
  assert.deepEqual([plan.installed, plan.before, plan.file], [false, mine, file]);
  applyHooks('claude', mine);
  const settings = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(settings.model, 'opus');
  assert.equal(settings.hooks.Stop[0].hooks[0].command, 'say done');
  assert.match(settings.hooks.Stop[1].hooks[0].command, /AGENTTERM_HOOKS/);
  assert.equal(planHooks('claude').installed, true);
  applyHooks('claude', planHooks('claude').before);
  assert.equal(fs.readFileSync(file, 'utf8'), mine);
});

test('Copilot CLI gets a file of its own, which removing deletes', t => {
  const dir = process.env.COPILOT_HOME = tempDir(t);
  applyHooks('copilot', '');
  assert.deepEqual(fs.readdirSync(path.join(dir, 'hooks')), ['agentterm.json']);
  applyHooks('copilot', planHooks('copilot').before);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'hooks')), []);
});

test('settings that changed after they were shown, or are not JSON, are left alone', t => {
  const dir = process.env.CLAUDE_CONFIG_DIR = tempDir(t);
  const file = write(dir, 'settings.json', '{}');
  const { before } = planHooks('claude');
  fs.writeFileSync(file, '{"model":"x"}');
  assert.throws(() => applyHooks('claude', before), /changed since/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{"model":"x"}');
  fs.writeFileSync(file, '{ // mine\n}');
  assert.throws(() => planHooks('claude'), /left alone/);
});

test('hook events need the secret, and keep their address after a restart', async t => {
  const dir = tempDir(t);
  const events = [];
  const start = async () => {
    const server = new HookServer(dir, (...event) => events.push(event));
    cleanup(t, () => server.close());
    await server.open();
    return server;
  };
  const first = await start();
  const address = first.address('s1');
  assert.equal((await fetch(address.replace(/[\w-]+\/s1$/, 'guess/s1/claude/Stop'), { method: 'POST', body: '{}' })).status, 403);
  await post(address, 'claude', 'Stop', { cwd: 'x' });
  assert.deepEqual(events, [['s1', 'claude', 'Stop', { cwd: 'x' }]]);
  first.close();
  assert.equal((await start()).address('s1'), address);
});

test('a write that an agent reports belongs to its session only', t => {
  t.mock.timers.enable({ apis: ['Date'] });
  const [mine, other] = [new Ownership(), new Ownership()];
  const both = { active: true, othersActive: true };
  for (const o of [mine, other]) o.written('f', both);
  assert.deepEqual([mine.of('f'), other.of('f')], ['unclear', 'unclear']);
  mine.reported('f', true);
  other.reported('f', false);
  for (const o of [mine, other]) o.written('f', both); // the file system can repeat itself
  assert.deepEqual([mine.of('f'), other.of('f')], ['own', 'others']);

  other.written('f', { active: true, othersActive: false }); // now it can only have been this one
  assert.equal(other.of('f'), 'own');
  t.mock.timers.tick(5000);
  other.reported('f', false);
  assert.equal(other.of('f'), 'own');

  other.written('g', { active: true, othersActive: false }); // the writer had been quiet, so it did not seem active
  other.reported('g', false);
  assert.equal(other.of('g'), 'others');
});

test('events set the status of the session that sent them, and settle who wrote a shared file', async t => {
  const [dir, folder] = [tempDir(t, 'data'), tempDir(t)];
  const latest = new Map();
  const status = new Map();
  const sessions = new Sessions({
    openHost: () => PtyHost.open(dir), findHost: () => PtyHost.find(dir), dataDir: dir,
    send: (channel, e) => { if (channel === 'session:changes') latest.set(e.id, e.changes); if (channel === 'session:status') status.set(e.id, e.status); },
  });
  cleanup(t, () => sessions.closeAll());
  const shell = (await detectShells()).find(s => s.kind === 'gitbash');
  if (!shell) return t.skip('Git Bash is not installed');
  // Two "agents" busy in one folder at the same moment. Only the first has hooks: it runs the installed command.
  process.env.CLAUDE_CONFIG_DIR = tempDir(t);
  const { after } = planHooks('claude');
  const command = event => JSON.parse(after).hooks[event][0].hooks[0].command;
  const event = JSON.stringify({ tool_name: 'Write', tool_input: { file_path: 'made.txt' }, cwd: folder });
  write(folder, 'event.json', event);
  write(folder, 'agent.sh', `sleep 4; echo hi > made.txt\ncat event.json | { ${command('PostToolUse')}; }\nsleep 3\necho '{}' | { ${command('PermissionRequest')}; }\nsleep 30\n`);
  const run = text => sessions.create({ agentId: 'custom', command: text, folder, isolate: false, shell });
  const other = await run('for i in $(seq 100); do echo $i; sleep 0.2; done');
  const hooked = await run('bash agent.sh'); // second, so that its file is new to both
  const owner = id => latest.get(id)?.find(c => c.path === 'made.txt')?.owner;
  await until(() => owner(hooked.id) === 'own' && owner(other.id) === 'others', 'the file to belong to the session that reported it');
  await until(() => status.get(hooked.id) === 'needs-you', 'the permission event');
  assert.equal(status.get(other.id), 'working');
  sessions.get(hooked.id).write('y');
  await until(() => status.get(hooked.id) !== 'needs-you', 'an answer to clear it');
});
