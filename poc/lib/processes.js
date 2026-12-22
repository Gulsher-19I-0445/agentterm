// Which process started which.

const { execFile } = require('child_process');
const path = require('path');

const LIST = process.platform === 'win32'
  ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    'Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }']]
  : ['ps', ['-A', '-o', 'pid=,ppid=']];

function run(file, args) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true, timeout: 15000, maxBuffer: 16 * 1024 * 1024 }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });
}

// When a Git Bash script runs `exec node`, as npm's launchers do, the chain of parents Windows records
// stops short of the shell. Git Bash's own ps has the real parent.
async function gitBashParents(bash) {
  const rows = (await run(path.resolve(bash, '..', '..', 'usr', 'bin', 'ps.exe'), [])).split(/\r?\n/)
    .map(line => /^[\sA-Z]*(\d+)\s+(\d+)\s+\d+\s+(\d+)/.exec(line)).filter(Boolean).map(m => m.slice(1).map(Number));
  const windowsPid = new Map(rows.map(([pid, , winpid]) => [pid, winpid]));
  return rows.map(([, ppid, winpid]) => [winpid, windowsPid.get(ppid)]).filter(([, parent]) => parent);
}

// Map of process id -> parent's id, for everything running.
async function parents(shells) {
  const bash = shells.find(shell => shell.kind === 'gitbash');
  const [listing, known] = await Promise.all([run(...LIST), bash ? gitBashParents(bash.file).catch(() => []) : []]);
  return new Map([...listing.trim().split(/\r?\n/).map(line => line.trim().split(/\s+/).map(Number)), ...known]);
}

// The process and everything above it, nearest first. Empty when it is not running.
function lineage(pid, parentOf) {
  const line = [];
  for (let at = pid; parentOf.has(at) && !line.includes(at); at = parentOf.get(at)) line.push(at);
  return line;
}

module.exports = { parents, lineage };
