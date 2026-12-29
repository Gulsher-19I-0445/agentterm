const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
require('./hide-consoles');

// Like t.after, but last in, first out: sessions close before the folders they use are deleted.
const cleanups = new WeakMap();
function cleanup(t, fn) {
  if (!cleanups.has(t)) {
    cleanups.set(t, []);
    t.after(async () => { for (const step of cleanups.get(t).reverse()) await step(); });
  }
  cleanups.get(t).push(fn);
}

function tempDir(t, name = 'work') {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'agentterm-test-')));
  // A shell that was just killed holds its folder for a moment.
  cleanup(t, () => until(() => { try { fs.rmSync(base, { recursive: true, force: true }); return true; } catch { return false; } }, `${base} to be released`));
  const dir = path.join(base, name);
  fs.mkdirSync(dir);
  return dir;
}

function write(root, rel, text) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args],
  { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

function tempRepo(t, files = { 'a.txt': 'one\n', 'b.txt': 'two\n' }) {
  const root = tempDir(t, 'my repo');
  git(root, 'init', '-q', '-b', 'main');
  for (const [rel, text] of Object.entries(files)) write(root, rel, text);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'init');
  return root;
}

async function until(check, what, ms = 20000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await new Promise(r => setTimeout(r, 50));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

// Runs PowerShell up to a point, and from there when the returned function is called. Windows only.
async function inTwoSteps(first, then) {
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'; ${first}; 'ready'; [void][Console]::In.ReadLine(); ${then}`],
    { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  const over = new Promise(resolve => child.once('exit', resolve));
  await Promise.race([new Promise(resolve => child.stdout.once('data', resolve)), over.then(() => { throw new Error('PowerShell failed'); })]);
  return () => { if (!child.stdin.writableEnded) child.stdin.end('\n'); return over; };
}

// Another program holds the file, as a virus scanner does. Returns what lets go of it.
const holdFile = file => inTwoSteps(`$file = [IO.File]::Open('${file}', 'Open', 'Read', 'None')`, '$file.Close()');

// Returns what lets the process go on.
const pauseProcess = pid => inTwoSteps(`Add-Type -Namespace Win -Name Nt -MemberDefinition '[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr p); [DllImport("ntdll.dll")] public static extern int NtResumeProcess(IntPtr p);'
  $process = Get-Process -Id ${pid}; $handle = $process.Handle; [void][Win.Nt]::NtSuspendProcess($handle)`, '[void][Win.Nt]::NtResumeProcess($handle); $process.Close()');

module.exports = { cleanup, holdFile, pauseProcess, tempDir, tempRepo, write, git, until };
