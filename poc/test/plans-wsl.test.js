// On its own because it points COPILOT_HOME, which the whole process shares, inside WSL.

const test = require('node:test');
const { execFileSync } = require('child_process');
const path = require('path');
const { PtyHost } = require('../host/client');
const { Sessions } = require('../lib/sessions');
const { detectShells } = require('../lib/shells');
const { cleanup, tempDir, until } = require('./helpers');

test("a Copilot plan inside WSL reaches its session", async t => {
  const wsl = (await detectShells()).find(s => s.kind === 'wsl');
  if (!wsl) return t.skip('WSL is not installed');
  const run = (...args) => execFileSync('wsl.exe', ['-d', wsl.distro, '--exec', ...args], { encoding: 'utf8' }).trim();
  const home = run('mktemp', '-d', '/tmp/agentterm-test-XXXXXX');
  cleanup(t, () => run('rm', '-rf', home));
  process.env.COPILOT_HOME = home;
  process.env.WSLENV = 'COPILOT_HOME';

  const dir = tempDir(t, 'data');
  const plans = [];
  const sessions = new Sessions({
    openHost: () => PtyHost.open(dir), findHost: () => PtyHost.find(dir), worktreesDir: path.join(dir, 'worktrees'),
    send: (channel, event) => { if (channel === 'session:plans') plans.push(...event.plans); },
  });
  cleanup(t, () => sessions.closeAll());
  const command = `d=${home}/session-state/one; mkdir -p $d; echo '# Plan' > $d/plan.md; `
    + `printf '{"type":"session.start","timestamp":"%s","data":{"context":{"cwd":"%s"}}}\\n' "$(date -u +%FT%T.%3NZ)" "$PWD" > $d/events.jsonl`;
  await sessions.create({ agentId: 'copilot', command, folder: tempDir(t), shell: wsl, isolate: false });
  const expected = `\\\\wsl.localhost\\${wsl.distro}${home.split('/').join('\\')}\\session-state\\one\\plan.md`;
  await until(() => plans.includes(expected), `${expected}, got ${plans}`);
});
