// One session = one agent in a PTY, plus its status and its change tracker.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { pathToFileURL, fileURLToPath } = require('url');
const { findAgent, isWaiting } = require('./agents');
const { trackGit, trackSnapshot, Ownership, readVersion, isIgnored, toPosix } = require('./changes');
const { addWorktree, currentBranch, discardWorktree, hasCommits, repoRoot } = require('./git');
const { findLinks, resolveFile } = require('./links');
const { isInside, oneWslName } = require('./paths');
const { Plans } = require('./plans');
const { PromptLine, nameFromPrompt } = require('./prompt-line');
const { launchSpec } = require('./shells');
const { StatusTracker } = require('./status');

const SIZE = { cols: 120, rows: 30 };
const REFRESH_DELAY_MS = 300;
const RECENTLY_ACTIVE_MS = 3000;
const POLL_MS = 3000;

// Until its first prompt, a session is named after its branch.
function firstName({ branch, agent }, taken) {
  const base = branch?.replace(/^agent\//, '') || agent.name;
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base} ${n}`;
  return name;
}

const isBinary = buf => buf.subarray(0, 8000).includes(0);

class Session {
  #host;
  #send;
  #peers;
  #tracker;
  #status;
  #ownership = new Ownership();
  #watcher = null;
  #pollTimer = null;
  #touched = new Set();
  #refreshTimer = null;
  #refreshing = false;
  #refreshAgain = false;
  #published = '';
  #lastActive = 0;
  #shell;
  #startedAt = 0;
  #pid = null;
  #lastInput = 0;
  #promptLine = new PromptLine();

  constructor({ info, tracker, host, send, peers }) {
    this.info = info;
    this.#tracker = tracker;
    this.#host = host;
    this.#send = send;
    this.#peers = peers;
    this.#status = new StatusTracker({
      ...SIZE,
      isWaiting: lines => isWaiting(findAgent(info.agent.id, info.command), lines),
      onChange: status => {
        this.#lastActive = Date.now();
        send('session:status', { id: info.id, status });
      },
      onQuiet: () => this.scheduleRefresh(),
    });
  }

  async start({ shell, env }) {
    const { id, command, cwd, root } = this.info;
    this.#watch(root);
    this.#shell = shell;
    this.#startedAt = Date.now();
    const spec = launchSpec(shell, command, cwd);
    await this.#host.spawn({ id, ...SIZE, file: spec.file, args: spec.args, cwd: spec.cwd, env: { ...env, ...spec.env, AGENTTERM_SESSION: id } });
  }

  #watch(root) {
    try {
      this.#watcher = fs.watch(root, { recursive: true }, (_event, file) => file && this.#written(toPosix(String(file))));
      this.#watcher.on('error', err => console.error('watch error', err.message));
    } catch {
      // Folders inside WSL cannot be watched from Windows.
      this.#pollTimer = setInterval(() => this.refresh(), POLL_MS);
    }
  }

  get active() { return this.#status.status === 'working' || Date.now() - this.#lastActive < RECENTLY_ACTIVE_MS; }

  // What lib/plans.js needs to tell whose agent wrote a plan, or null before its shell is running.
  get launch() {
    const { id, agent, cwd, root } = this.info;
    return this.#pid && { id, agentId: agent.id, cwd, root, shell: this.#shell, startedAt: this.#startedAt, lastInput: this.#lastInput, pid: this.#pid };
  }

  started(pid) { this.#pid = pid; }

  plans({ files, touched }) {
    const refs = list => list.map(abs => this.#refFor(abs));
    this.#send('session:plans', { id: this.info.id, plans: refs(files), touched: refs(touched) });
  }

  output(data) {
    this.#status.output(data);
    this.#send('pty:data', { id: this.info.id, data });
  }

  exited(exitCode) {
    this.#status.exit(exitCode);
    this.#send('pty:exit', { id: this.info.id, exitCode });
    this.scheduleRefresh();
  }

  rename(name) {
    this.info.name = name;
    this.info.named = true;
    this.#send('session:named', { id: this.info.id, name });
  }

  // The first prompt says what the session is for. A menu answer, an agent's own command or a shell command does not.
  #nameFrom(prompt) {
    if (!prompt || this.info.named || this.info.agent.id === 'shell') return;
    if (this.#status.status === 'needs-you' || prompt.startsWith('/')) return;
    this.rename(nameFromPrompt(prompt));
  }

  write(data) {
    this.#nameFrom(this.#promptLine.input(data));
    this.#status.input(data);
    if (/[\r\n]/.test(data)) this.#lastActive = this.#lastInput = Date.now();
    this.#host.write(this.info.id, data);
  }

  resize(cols, rows) {
    this.#status.resize(cols, rows);
    this.#host.resize(this.info.id, cols, rows);
  }

  async dispose() {
    clearTimeout(this.#refreshTimer);
    clearInterval(this.#pollTimer);
    this.#watcher?.close();
    this.#status.dispose();
    this.#host.kill(this.info.id);
    await this.#tracker.dispose();
  }

  #written(rel) {
    if (isIgnored(rel)) return;
    const abs = path.join(this.info.root, rel);
    const othersActive = this.#peers().some(peer => peer !== this && isInside(peer.info.root, abs) && peer.active);
    this.#ownership.written(rel, { active: this.active, othersActive });
    this.scheduleRefresh(rel);
  }

  scheduleRefresh(rel) {
    if (rel) this.#touched.add(rel);
    clearTimeout(this.#refreshTimer);
    this.#refreshTimer = setTimeout(() => this.refresh(), REFRESH_DELAY_MS);
  }

  async refresh() {
    if (this.#refreshing) { this.#refreshAgain = true; return; }
    this.#refreshing = true;
    try {
      const touched = [...this.#touched];
      this.#touched.clear();
      const changes = (await this.#tracker.changes()).map(c => ({ ...c, others: this.#ownership.isOthers(c.path) }));
      if (this.info.mode === 'git') this.info.branch = await currentBranch(this.info.root);
      const update = { id: this.info.id, branch: this.info.branch, changes };
      const key = JSON.stringify(update);
      if (key !== this.#published || touched.length) {
        this.#published = key;
        this.#send('session:changes', { ...update, touched });
      }
    } catch (err) {
      console.error('refresh failed', err.message);
    } finally {
      this.#refreshing = false;
      if (this.#refreshAgain) { this.#refreshAgain = false; this.scheduleRefresh(); }
    }
  }

  // A file is named by its path relative to the root, or by its absolute path when it is outside the root.
  #refFor(abs) { return isInside(this.info.root, abs) ? toPosix(path.relative(this.info.root, abs)) : abs; }

  async file(ref) {
    const outside = path.isAbsolute(ref);
    const abs = outside ? ref : path.join(this.info.root, ref);
    const [original, modified] = await Promise.all([outside ? { exists: false } : this.#tracker.original(ref), readVersion(abs)]);
    const binary = [original, modified].some(v => v.content && isBinary(v.content));
    const text = v => (!binary && v.content ? v.content.toString('utf8') : '');
    return {
      abs, fileUrl: pathToFileURL(abs).href, original: text(original), modified: text(modified),
      exists: modified.exists, binary, tooLarge: Boolean(original.tooLarge || modified.tooLarge),
    };
  }

  #linkContext() { return { shell: this.info.shell, bases: [...new Set([this.info.cwd, this.info.root])] }; }

  async links(text) {
    const links = await findLinks(text, this.#linkContext());
    return links.map(({ path: abs, ...link }) => (abs ? { ...link, ref: this.#refFor(abs) } : link));
  }

  // Follows a relative link inside a rendered document.
  async linkedFile(fromUrl, href) {
    const url = new URL(href, fromUrl);
    if (url.protocol !== 'file:') return null;
    const abs = await resolveFile(fileURLToPath(url), this.#linkContext());
    return abs && this.#refFor(abs);
  }
}

class Sessions {
  #byId = new Map();
  #openHost;
  #findHost;
  #hostPromise = null;
  #closing = false;
  #send;
  #worktrees;
  #plans = new Plans({
    sessions: () => [...this.#byId.values()].map(session => session.launch).filter(Boolean),
    publish: (id, plans) => this.#byId.get(id)?.plans(plans),
  });

  constructor({ openHost, findHost, send, worktreesDir }) {
    this.#openHost = openHost;
    this.#findHost = findHost;
    this.#send = send;
    this.#worktrees = worktreesDir;
  }

  #host() {
    this.#hostPromise ??= this.#openHost().then(host => this.#use(host)).catch(err => { this.#hostPromise = null; throw err; });
    return this.#hostPromise;
  }

  #use(host) {
    // Reattaching to these is feature A5. Until then nothing can show them, so they must not run on unseen.
    for (const id of host.running) host.kill(id);
    host.on('started', (id, pid) => this.#byId.get(id)?.started(pid));
    host.on('data', (id, data) => this.#byId.get(id)?.output(data));
    host.on('exit', (id, exitCode) => this.#byId.get(id)?.exited(exitCode));
    host.on('lost', () => {
      this.#hostPromise = null;
      for (const session of this.#byId.values()) session.exited(-1);
    });
    return host;
  }

  // Call once at startup, before any session is created.
  async endLeftovers() {
    const host = await this.#findHost();
    if (host) this.#hostPromise = Promise.resolve(this.#use(host));
  }

  async create({ agentId, command, folder, isolate, shell }) {
    if (!folder || !fs.existsSync(folder)) throw new Error(`Folder not found: ${folder}`);
    const { id: agent, name, icon } = findAgent(agentId, command);
    const real = oneWslName(fs.realpathSync.native(folder)); // short names and links would not match git's paths
    const info = {
      id: crypto.randomUUID(), agent: { id: agent, name, icon }, command, shell,
      folder, root: real, cwd: real, name: '', named: false, mode: 'snapshot', branch: null, worktree: null, truncated: false,
    };

    // Without isolation, a repo git will not open can still be tracked as a plain folder.
    const repo = await repoRoot(real).catch(err => { if (isolate) throw err; return null; });
    const undo = [];
    try {
      if (repo) {
        info.mode = 'git';
        info.root = repo;
        if (isolate && await hasCommits(repo)) {
          const stamp = Date.now().toString(36);
          const [dir, branch] = [path.join(this.#worktrees, `${path.basename(repo)}-${agent}-${stamp}`), `agent/${agent}-${stamp}`];
          await addWorktree(repo, dir, branch, { forWsl: shell.kind === 'wsl' });
          undo.push(() => discardWorktree(repo, dir, branch));
          info.worktree = info.root = dir;
          info.cwd = path.join(dir, path.relative(repo, real));
          fs.mkdirSync(info.cwd, { recursive: true }); // the folder may not be committed yet
        }
        info.branch = await currentBranch(info.root).catch(() => null);
      }
      const tracker = await (repo ? trackGit(info.root) : trackSnapshot(info.root));
      undo.push(() => tracker.dispose());
      info.truncated = Boolean(tracker.truncated);

      const host = await this.#host();
      // closeAll has already listed the sessions to close. Nothing may be awaited between this and the spawn.
      if (this.#closing) throw new Error('AgentTerm is closing');
      info.name = firstName(info, new Set([...this.#byId.values()].map(s => s.info.name)));
      const session = new Session({ info, tracker, host, send: this.#send, peers: () => [...this.#byId.values()] });
      this.#byId.set(info.id, session);
      undo.push(() => this.close(info.id));
      const env = { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' };
      delete env.ELECTRON_RUN_AS_NODE;
      await session.start({ shell, env });
      this.#plans.watch(shell);
      return info;
    } catch (err) {
      for (const step of undo.reverse()) await step().catch(e => console.error('cleanup failed', e.message));
      throw err;
    }
  }

  get(id) { return this.#byId.get(id); }

  async close(id) {
    const session = this.#byId.get(id);
    this.#byId.delete(id);
    await session?.dispose();
  }

  async closeAll() {
    this.#closing = true;
    this.#plans.stop();
    if (!this.#hostPromise) return;
    const host = await this.#hostPromise;
    await Promise.allSettled([...this.#byId.keys()].map(id => this.close(id)));
    await host.close();
  }
}

module.exports = { Sessions };
