// One session = one agent in a PTY, plus its status and its change tracker.

const { isUtf8 } = require('buffer');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { isDeepStrictEqual } = require('util');
const { pathToFileURL, fileURLToPath } = require('url');
const { canResume, findAgent, isWaiting, readHook, resumeCommand } = require('./agents');
const { trackGit, trackSnapshot, Ownership, readVersion, isIgnored, toPosix } = require('./changes');
const { addWorktree, currentBranch, discardWorktree, hasCommits, repoRoot } = require('./git');
const { HookServer } = require('./hook-server');
const { findLinks, resolveFile } = require('./links');
const { isInside, oneWslName } = require('./paths');
const { Plans } = require('./plans');
const { PromptLine, nameFromPrompt } = require('./prompt-line');
const { SessionStore } = require('./session-store');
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
  #remember;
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
  #usage = new Map(); // agent name -> usage
  #lastActive = 0;
  #shell;
  #startedAt = 0;
  #pid = null;
  #lastInput = 0;
  #promptLine = new PromptLine();

  constructor({ info, tracker, host, send, peers, remember }) {
    this.info = info;
    this.#remember = remember;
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

  async start({ shell, command, env }) {
    const { id, cwd, root } = this.info;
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

  conversed(conversation) {
    if (isDeepStrictEqual(this.info.conversation, conversation)) return;
    this.info.conversation = conversation;
    this.#remember(this.info);
  }

  used(agent, usage) {
    if (isDeepStrictEqual(this.#usage.get(agent) ?? null, usage)) return;
    this.#usage.set(agent, usage);
    this.#send('session:usage', { id: this.info.id, agent, usage });
  }

  hook(status) { this.#status.hook(status); }

  // Some session's agent reported writing this file.
  reported(abs, mine) {
    if (!isInside(this.info.root, abs)) return;
    this.#ownership.reported(toPosix(path.relative(this.info.root, abs)), mine);
    this.scheduleRefresh();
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
    this.#remember(this.info);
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

  #absFor(ref) { return path.isAbsolute(ref) ? ref : path.join(this.info.root, ref); }

  async file(ref) {
    const abs = this.#absFor(ref);
    const [original, modified] = await Promise.all([path.isAbsolute(ref) ? { exists: false } : this.#tracker.original(ref), readVersion(abs)]);
    const binary = [original, modified].some(v => v.content && isBinary(v.content));
    const text = v => (!binary && v.content ? v.content.toString('utf8') : '');
    return {
      abs, fileUrl: pathToFileURL(abs).href, original: text(original), modified: text(modified),
      exists: modified.exists, binary, tooLarge: Boolean(original.tooLarge || modified.tooLarge),
      isUtf8: !modified.content || isUtf8(modified.content),
    };
  }

  // Writes only if the file still holds `expected` (null for no file). Otherwise returns what it holds now.
  async save(ref, text, expected) {
    const abs = this.#absFor(ref);
    const { exists, content } = await readVersion(abs);
    const disk = exists ? content?.toString('utf8') : null;
    if (disk !== expected) return { conflict: true, disk };
    await fs.promises.writeFile(abs, text);
    this.scheduleRefresh(path.isAbsolute(ref) ? undefined : ref);
    return { conflict: false };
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
  #store;
  #hooks;
  #plans = new Plans({
    sessions: () => [...this.#byId.values()].map(session => session.launch).filter(Boolean),
    publish: (id, plans) => this.#byId.get(id)?.plans(plans),
    conversed: (id, conversation) => this.#byId.get(id)?.conversed(conversation),
    used: (id, agent, usage) => this.#byId.get(id)?.used(agent, usage),
  });

  constructor({ openHost, findHost, send, dataDir }) {
    this.#openHost = openHost;
    this.#findHost = findHost;
    this.#send = send;
    this.#worktrees = path.join(dataDir, 'worktrees');
    this.#hooks = new HookServer(dataDir, (...event) => this.#hookEvent(...event));
    this.#store = new SessionStore(path.join(dataDir, 'sessions.json'));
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

  #hookEvent(id, agentId, event, payload) {
    const session = this.#byId.get(id);
    if (!session) return;
    const { status, wrote } = readHook(agentId, event, payload);
    if (status !== undefined) session.hook(status);
    for (const abs of wrote) for (const each of this.#byId.values()) each.reported(abs, each === session);
  }

  // Sessions that are no longer open, newest first.
  previous() {
    return this.#store.list().filter(r => !this.#byId.has(r.id)).map(({ id, name, agent, folder, startedAt, conversation }) =>
      ({ id, name, agent, folder, startedAt, resumes: canResume(conversation) }));
  }

  #publishPrevious() { this.#send('session:previous', this.previous()); }

  record(id) { return this.#store.get(id); }

  forget(id) {
    this.#store.remove(id);
    this.#publishPrevious();
  }

  // Continues a closed session's conversation, or starts its agent again when the agent cannot do that.
  async resume(id, shell) {
    const record = this.#store.get(id);
    if (!record || this.#byId.has(id)) throw new Error('This session is no longer in the list');
    const { agent, command, cwd, conversation } = record;
    const launch = canResume(conversation) ? resumeCommand(record, conversation) : command;
    const info = await this.create({ agentId: agent.id, command, folder: cwd, isolate: false, shell }, { record, launch });
    this.forget(id);
    return info;
  }

  async create({ agentId, command, folder, isolate, shell }, { record, launch = command } = {}) {
    if (!folder || !fs.existsSync(folder)) throw new Error(`Folder not found: ${folder}`);
    const { id: agent, name, icon } = findAgent(agentId, command);
    const real = oneWslName(fs.realpathSync.native(folder)); // short names and links would not match git's paths
    const info = {
      id: crypto.randomUUID(), agent: { id: agent, name, icon }, command, shell,
      folder, root: real, cwd: real, name: '', named: false, mode: 'snapshot', branch: null, worktree: null, truncated: false,
      conversation: null, startedAt: Date.now(),
    };
    if (record) for (const kept of ['name', 'named', 'folder', 'worktree', 'conversation']) info[kept] = record[kept];

    // Without isolation, a repo git will not open can still be tracked as a plain folder.
    const repo = await repoRoot(real).catch(err => { if (isolate) throw err; return null; });
    // A resumed session may run in its worktree, but belongs to the project it was started in.
    info.project = info.folder === folder ? repo ?? real : await repoRoot(info.folder).catch(() => null) ?? info.folder;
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
      await this.#hooks.open();
      // closeAll has already listed the sessions to close. Nothing may be awaited between this and the spawn.
      if (this.#closing) throw new Error('AgentTerm is closing');
      info.name ||= firstName(info, new Set([...this.#byId.values()].map(s => s.info.name)));
      const session = new Session({ info, tracker, host, send: this.#send, peers: () => [...this.#byId.values()], remember: i => this.#store.save(i) });
      this.#byId.set(info.id, session);
      undo.push(() => this.close(info.id));
      const env = { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor', AGENTTERM_HOOKS: this.#hooks.address(info.id) ?? '' };
      delete env.ELECTRON_RUN_AS_NODE;
      await session.start({ shell, command: launch, env });
      this.#store.save(info);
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
    this.#publishPrevious();
  }

  async closeAll() {
    this.#closing = true;
    this.#plans.stop();
    this.#hooks.close();
    if (!this.#hostPromise) return;
    const host = await this.#hostPromise;
    await Promise.allSettled([...this.#byId.keys()].map(id => this.close(id)));
    await host.close();
  }
}

module.exports = { Sessions };
