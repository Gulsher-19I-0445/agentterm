const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('child_process');
const pty = require('@lydell/node-pty');
const { endLeftovers } = require('../host/leftovers');
const { cleanup, until } = require('./helpers');

const isRunning = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const markedAs = id => ({ ...process.env, AGENTTERM_SESSION: id });
const WAITS = ['-e', 'setInterval(() => {}, 1000)'];

// A program that Git Bash was ended before it could start: created suspended, by a program that is gone.
const suspended = env => Number(execFileSync('powershell.exe', ['-NoProfile', '-Command', `
  Add-Type -Namespace Win -Name Api -MemberDefinition '[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern bool CreateProcess(string app, System.Text.StringBuilder line, IntPtr a, IntPtr b, bool inherit, uint flags, IntPtr env, string dir, byte[] startup, int[] result);'
  $startup = New-Object byte[] 104; $startup[0] = 104; $result = New-Object int[] 6
  [void][Win.Api]::CreateProcess([NullString]::Value, (New-Object Text.StringBuilder 'ping.exe -n 60 127.0.0.1'), 0, 0, $false, 0x08000004, 0, [NullString]::Value, $startup, $result)
  $result[4]`], { env, encoding: 'utf8', windowsHide: true }));

test('what a closed PTY left is ended, and nothing else', { skip: process.platform !== 'win32' }, async t => {
  const end = pid => cleanup(t, () => { if (isRunning(pid)) process.kill(pid); });
  const inPty = async id => {
    const proc = pty.spawn(process.execPath, WAITS, { env: markedAs(id) });
    cleanup(t, () => proc.kill());
    await until(() => proc.pid && isRunning(proc.pid), 'the program to start');
    return proc.pid;
  };
  const outside = options => {
    const { pid } = spawn(process.execPath, WAITS, { env: markedAs('closed'), stdio: 'ignore', ...options });
    end(pid);
    return pid;
  };
  const [left, other] = [await inPty('closed'), await inPty('open')];
  const [ownConsole, noConsole] = [outside({ windowsHide: true }), outside({ detached: true })];
  const neverStarted = suspended(markedAs('closed'));
  assert.ok(neverStarted > 0);
  end(neverStarted);

  const ended = await endLeftovers(process.pid, ['closed', 'another']);
  assert.deepEqual(ended.map(line => parseInt(line, 10)).sort(), [left, neverStarted].sort());
  await until(() => !isRunning(left) && !isRunning(neverStarted), 'them to end');
  assert.deepEqual([other, ownConsole, noConsole].map(isRunning), [true, true, true]);
  assert.deepEqual(await endLeftovers(process.pid, ['closed']), []);
});
