// Commits and pushes a session's branch, opens its pull request with the GitHub CLI, and follows the checks.

const { execFile } = require('child_process');
const { isDeepStrictEqual } = require('util');
const { git } = require('./git');

const POLL_MS = 30000;
const SETTLED_POLL_MS = 120000; // when no check is running
const NO_PROMPTS = { GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0', GH_NO_UPDATE_NOTIFIER: '1' };
const STATUS_WORD = { A: 'added', M: 'changed', D: 'deleted' };

function gh(cwd, args, input = '') {
  return new Promise((resolve, reject) => {
    const child = execFile('gh', args, { cwd, encoding: 'utf8', windowsHide: true, env: { ...process.env, ...NO_PROMPTS } }, (err, stdout, stderr) => {
      if (err?.code === 'ENOENT') return reject(new Error('The GitHub CLI (gh) is not installed. See https://cli.github.com'));
      if (err) return reject(Object.assign(new Error(stderr.trim() || err.message), { stdout }));
      resolve(stdout);
    });
    child.stdin.end(input);
  });
}

async function uncommitted(root) {
  const out = await git(root, ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all']);
  return out.split('\0').filter(Boolean).map(line => ({ status: line.slice(0, 2).includes('D') ? 'D' : /[A?]/.test(line.slice(0, 2)) ? 'A' : 'M', path: line.slice(3) }));
}

const succeeds = (root, args) => git(root, args).then(() => true, () => false);

async function defaultBase(root, startedFrom) {
  if (startedFrom && await succeeds(root, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${startedFrom}`])) return startedFrom;
  const head = await git(root, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']).catch(() => '');
  return head.trim().replace(/^origin\//, '') || startedFrom || 'main';
}

// `gh pr checks` fails when a check failed or is still running, and still prints them all.
async function readChecks(root, number) {
  let out;
  try { out = await gh(root, ['pr', 'checks', String(number), '--json', 'name,bucket,link']); }
  catch (err) {
    if (/no checks reported/i.test(err.message)) return [];
    if (!err.stdout) throw err;
    out = err.stdout;
  }
  return JSON.parse(out).map(({ name, bucket }) => ({ name, bucket }));
}

class PullRequest {
  #info;
  #changes; // () => what the session changed: [{ path, owner }]
  #remember;
  #publish;
  #timer = null;
  #last = null;
  #isStopped = false;

  constructor({ info, changes, remember, publish }) {
    this.#info = info;
    this.#changes = changes;
    this.#remember = remember;
    this.#publish = publish;
    if (info.pullRequest) this.#check();
  }

  // The uncommitted files: { own, unclear }. In a worktree everything is the session's. In a shared folder
  // only its own changes are, and the unclear ones are left out.
  async #files() {
    const files = await uncommitted(this.#info.root);
    if (this.#info.worktree) return { own: files, unclear: [] };
    const owners = new Map((await this.#changes()).map(({ path, owner }) => [path, owner]));
    const ownedAs = owner => files.filter(file => owners.get(file.path) === owner);
    return { own: ownedAs('own'), unclear: ownedAs('unclear') };
  }

  // What the user is shown before anything happens: { branch, base, title, body, files, leftOut }.
  async draft() {
    const { root, name, named, baseBranch } = this.#info;
    const branch = await git(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']).then(out => out.trim(), () => null);
    if (!branch) throw new Error('This folder is not on a branch, so there is nothing to open a pull request from');
    if (!await succeeds(root, ['remote', 'get-url', 'origin'])) throw new Error('This repo has no remote named "origin" to push to');
    const base = await defaultBase(root, baseBranch);
    if (branch === base) throw new Error(`This session works on ${base} itself. Start one with isolation on, or switch to another branch`);
    const { own: files, unclear } = await this.#files();
    const leftOut = unclear.map(file => file.path);
    const from = await succeeds(root, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${base}`]) ? `origin/${base}` : base;
    const log = await git(root, ['log', '--reverse', '--format=%s', `${from}..HEAD`]).catch(() => '');
    const commits = log.split('\n').filter(Boolean);
    if (!files.length && !commits.length) {
      throw new Error(`There is nothing to put in a pull request yet${leftOut.length ? `. These files could be from another session, so commit the ones that belong in it first: ${leftOut.join(', ')}` : ''}`);
    }
    const title = named ? name : commits[0] ?? `Update ${files.length === 1 ? files[0].path : `${files.length} files`}`;
    const body = [
      ...(commits.length ? ['## Commits', ...commits.map(subject => `- ${subject}`), ''] : []),
      ...(files.length ? ['## Files', ...files.map(file => `- \`${file.path}\` ${STATUS_WORD[file.status]}`), ''] : []),
    ].join('\n');
    return { branch, base, title, body, files, leftOut };
  }

  // `files` are the paths the user saw. Can be called again after a failure: finished steps are not repeated.
  async create({ branch, base, title, body, files }) {
    const { root } = this.#info;
    if (!title.trim()) throw new Error('Give the pull request a title');
    const seen = new Set(files);
    const paths = (await this.#files()).own.map(file => file.path).filter(path => seen.has(path));
    if (paths.length) {
      const options = { env: { ...NO_PROMPTS, GIT_LITERAL_PATHSPECS: '1' }, input: paths.join('\0') };
      const fromInput = ['--pathspec-from-file=-', '--pathspec-file-nul'];
      await git(root, ['add', '-A', ...fromInput], options);
      await git(root, ['commit', '--only', '-m', title, ...fromInput], options);
    }
    await git(root, ['push', '--set-upstream', 'origin', `refs/heads/${branch}:refs/heads/${branch}`], { env: NO_PROMPTS });
    const out = await gh(root, ['pr', 'create', '--head', branch, '--base', base, '--title', title, '--body-file', '-'], body);
    const [url, number] = /https:\/\/\S+\/pull\/(\d+)/.exec(out) ?? [];
    if (!url) throw new Error(`gh did not name the new pull request: ${out.trim()}`);
    this.#info.pullRequest = { url, number: Number(number) };
    this.#remember();
    this.#check();
    return this.#info.pullRequest;
  }

  async #check() {
    const { root, pullRequest } = this.#info;
    clearTimeout(this.#timer);
    let found;
    try { found = { ...pullRequest, checks: await readChecks(root, pullRequest.number), error: null }; }
    catch (err) { found = { ...pullRequest, checks: null, error: err.message }; }
    if (this.#isStopped) return;
    if (!isDeepStrictEqual(found, this.#last)) this.#publish(found);
    this.#last = found;
    const isSettled = found.checks?.length && found.checks.every(({ bucket }) => bucket !== 'pending');
    this.#timer = setTimeout(() => this.#check(), isSettled ? SETTLED_POLL_MS : POLL_MS);
  }

  // For a window that has just loaded.
  show() { if (this.#last) this.#publish(this.#last); }

  stop() {
    this.#isStopped = true;
    clearTimeout(this.#timer);
  }
}

module.exports = { PullRequest };
