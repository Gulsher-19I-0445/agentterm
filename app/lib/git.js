const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

function git(cwd, args, { encoding = 'utf8', env, input } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile('git', args, { cwd, encoding, maxBuffer: 64 * 1024 * 1024, windowsHide: true, env: { ...process.env, LC_ALL: 'C', ...env } },
      (err, stdout, stderr) => {
        if (err) { err.stderr = String(stderr); err.message += '\n' + err.stderr; reject(err); } else resolve(stdout);
      });
    if (input !== undefined) child.stdin.end(input);
  });
}

async function repoRoot(folder) {
  try { return path.resolve((await git(folder, ['rev-parse', '--show-toplevel'])).trim()); }
  catch (err) {
    if (err.code === 'ENOENT' || /not a git repository/.test(err.stderr)) return null;
    throw new Error(`Git refuses to use this folder: ${err.stderr.trim()}`);
  }
}

async function hasCommits(root) {
  try { await git(root, ['rev-parse', '--verify', 'HEAD']); return true; } catch { return false; }
}

async function currentBranch(root) {
  try { return (await git(root, ['symbolic-ref', '--short', 'HEAD'])).trim(); }
  catch { return (await git(root, ['rev-parse', '--short', 'HEAD'])).trim(); } // detached
}

async function addWorktree(root, dir, branch, { forWsl = false } = {}) {
  if (forWsl && path.parse(root).root.toLowerCase() !== path.parse(dir).root.toLowerCase()) {
    throw new Error(`WSL can only use an isolated worktree when the repo is on ${path.parse(dir).root} Untick isolation to run in the folder itself.`);
  }
  // Git inside WSL would see Windows line endings as edits to every file, and commit them.
  const lineEndings = forWsl ? ['-c', 'core.autocrlf=false', '-c', 'core.eol=lf'] : [];
  const lock = forWsl ? ['--lock', '--reason', 'In use by an AgentTerm WSL session'] : [];
  await git(root, [...lineEndings, 'worktree', 'add', ...lock, '-b', branch, dir, 'HEAD']);
  if (forWsl) linkRelatively(dir);
}

// Undoes addWorktree for a session that never started.
async function discardWorktree(root, dir, branch) {
  await git(root, ['worktree', 'remove', '--force', '--force', dir]);
  await git(root, ['branch', '-D', branch]);
}

// Windows git links a worktree to its repo by a C:/ path that git inside WSL cannot follow. A relative link
// works in both. The link back stays absolute, so WSL sees the worktree as missing: hence --lock, which
// stops `git worktree prune` there from deleting it.
function linkRelatively(dir) {
  const link = path.join(dir, '.git');
  const target = fs.readFileSync(link, 'utf8').replace(/^gitdir:\s*/, '').trim();
  const file = fs.openSync(link, 'r+'); // git hides this file, and Windows refuses to recreate a hidden file
  fs.ftruncateSync(file);
  fs.writeSync(file, `gitdir: ${path.relative(dir, target).split(path.sep).join('/')}\n`, 0);
  fs.closeSync(file);
}

module.exports = { git, repoRoot, hasCommits, currentBranch, addWorktree, discardWorktree };
