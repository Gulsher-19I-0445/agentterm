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
const { Groups } = require('./groups');
const { HookServer } = require('./hook-server');
const { findLinks, resolveFile } = require('./links');
const { isInside, oneWslName } = require('./paths');
const { Plans } = require('./plans');
const { PromptLine, nameFromPrompt } = require('./prompt-line');
const { PullRequest } = require('./pull-request');
const { SessionStore } = require('./session-store');
const { launchSpec } = require('./shells');
const { StatusTracker } = require('./status');

const SIZE = { cols: 120, rows: 30 };
const REFRESH_DELAY_MS = 300;
const RECENTLY_ACTIVE_MS = 3000;
const POLL_MS = 3000;
const ANSWER_MS = 3000; // how long the window waits for the PTY host

// Until its first prompt, a session is named after its branch.
function firstName({ branch, agent }, taken) {
  const base = branch?.replace(/^agent\//, '') || agent.name;
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base} ${n}`;
  return name;
}

const isBinary = buf => buf.subarray(0, 8000).includes(0);

const OWNERSHIP_FILE = 'ownership.json';

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return undefined; }
}

// Continues the tracking of a session that ran on while the app was closed. If its baseline is gone, changes
// count from now. A running program must be listed even when its folder cannot be tracked at all.
async function continueTracking({ mode, root }, dir) {
  const open = () => (mode === 'git' ? trackGit(root, dir) : trackSnapshot(root, dir));
  try { return await open(); } catch (err) { console.error('tracking starts again:', err.message); }
  try {
    await fs.promises.rm(dir, { recursive: true, force: true });
    return await open();
  } catch (err) {
    console.error('changes are not tracked:', err.message);
    fs.mkdirSync(dir, { recursive: true });
    return { changes: async () => [], original: async () => ({ exists: false }), settle: async () => {}, dispose: () => fs.promises.rm(dir, { recursive: true, force: true }) };
  }
}

class Session {
  #host;
  #send;
  #peers;
  #remember;
  #tracker;
  #status;
  #trackerDir;
  #ownership;
  #ownershipSaved = '';
  #unseenRoots = []; // roots of sessions that also ran while the app was closed, until the changes from then are found
  #pullRequest;
  #isRunning = true;
  #isStopped = false; // the app has let go of this session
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
  #pid = null;
  #lastInput = 0;
  #promptLine = new PromptLine();

  constructor({ info, tracker, trackerDir, host, send, peers, remember }) {
    this.info = info;
    this.#shell = info.shell;
    this.#trackerDir = trackerDir;
    this.#ownership = new Ownership(readJson(path.join(trackerDir, OWNERSHIP_FILE)));
    this.#remember = remember;
    this.#tracker = tracker;
    this.#host = host;
    this.#send = send;
    this.#peers = peers;
    this.#pullRequest = new PullRequest({
      info,
      changes: () => this.#changes(),
      remember: () => remember(info),
      publish: pullRequest => send('session:pullRequest', { id: info.id, pullRequest }),
    });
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

  async start({ command, env }) {
    const { id, cwd, root } = this.info;
    this.#watch(root);
    this.info.startedAt = Date.now();
    const spec = launchSpec(this.#shell, command, cwd);
    await this.#host.spawn({ id, info: this.info, ...SIZE, file: spec.file, args: spec.args, cwd: spec.cwd, env: { ...env, ...spec.env } });
  }

  // Goes on with a session whose program kept running while the app was closed, as did those in `otherRoots`.
  continue(pid, otherRoots) {
    this.#pid = pid;
    this.#unseenRoots = otherRoots;
    this.#watch(this.info.root);
  }

  // Shows the session, with its screen, to a window that does not have it.
  async show() {
    const shown = await this.#host.attach(this.info.id).catch(() => ({ screen: '' }));
    if (shown.cols) this.#status.restore(shown);
    const { cols, rows, screen } = shown;
    this.#send('session:reattached', { info: this.info, status: this.#status.status, cols, rows, screen });
    this.#pullRequest.show();
    this.#published = ''; // what was sent before had no window to arrive in
    this.scheduleRefresh();
  }

  get pullRequest() { return this.#pullRequest; }

  get isRunning() { return this.#isRunning; }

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
    const { id, agent, cwd, root, startedAt, conversation } = this.info;
    return this.#pid && { id, agentId: agent.id, cwd, root, shell: this.#shell, startedAt, conversation, lastInput: this.#lastInput, pid: this.#pid };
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
    const rel = toPosix(path.relative(this.info.root, abs));
    this.#ownership.reported(rel, mine);
    this.scheduleRefresh(mine ? rel : undefined);
  }

  output(data) {
    this.#status.output(data);
    this.#send('pty:data', { id: this.info.id, data });
  }

  exited(exitCode) {
    this.#isRunning = false;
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

  #stop() {
    this.#isStopped = true;
    clearTimeout(this.#refreshTimer);
    clearInterval(this.#pollTimer);
    this.#watcher?.close();
    this.#pullRequest.stop();
    this.#status.dispose();
  }

  async dispose() {
    this.#stop();
    this.#host.kill(this.info.id);
    await this.#tracker.dispose();
  }

  // Lets go of the session without ending its program.
  async detach() {
    this.#stop();
    this.#saveOwnership();
    await this.#tracker.settle();
  }

  #saveOwnership() {
    const text = JSON.stringify(this.#ownership);
    if (text === this.#ownershipSaved) return;
    this.#ownershipSaved = text;
    fs.writeFileSync(path.join(this.#trackerDir, OWNERSHIP_FILE), text);
  }

  #written(rel) {
    if (isIgnored(rel)) return;
    const abs = path.join(this.info.root, rel);
    const othersActive = this.#peers().some(peer => peer !== this && isInside(peer.info.root, abs) && peer.active);
    this.#ownership.written(rel, { active: this.active, othersActive });
    this.scheduleRefresh(rel);
  }

  scheduleRefresh(rel) {
    if (this.#isStopped) return;
    if (rel) this.#touched.add(rel);
    clearTimeout(this.#refreshTimer);
    this.#refreshTimer = setTimeout(() => this.refresh(), REFRESH_DELAY_MS);
  }

  // What changed since the session started: [{ path, status, owner }].
  async #changes() {
    const changes = await this.#tracker.changes();
    for (const { path: rel } of changes) {
      if (this.#unseenRoots.some(root => isInside(root, path.join(this.info.root, rel)))) this.#ownership.unseen(rel);
    }
    this.#unseenRoots = [];
    return changes.map(change => ({ ...change, owner: this.#ownership.of(change.path) }));
  }

  async refresh() {
    if (this.#refreshing) { this.#refreshAgain = true; return; }
    this.#refreshing = true;
    try {
      const touched = [...this.#touched];
      this.#touched.clear();
      this.#saveOwnership();
      const changes = await this.#changes();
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
  #endHost;
  #hostPromise = null;
  #isUnanswered = false; // a PTY host from before does not answer. It may run agents that are not in the list
  #closing = false;
  #keepsRunning = false; // whether programs run on when the app closes or crashes
  #isShown = false; // a window has the list of sessions
  #send;
  #worktrees;
  #trackers;
  #store;
  #groups;
  #hooks;
  #plans = new Plans({
    sessions: () => [...this.#byId.values()].map(session => session.launch).filter(Boolean),
    publish: (id, plans) => this.#byId.get(id)?.plans(plans),
    conversed: (id, conversation) => this.#byId.get(id)?.conversed(conversation),
    used: (id, agent, usage) => this.#byId.get(id)?.used(agent, usage),
  });

  constructor({ openHost, findHost, endHost, send, dataDir }) {
    this.#openHost = openHost;
    this.#findHost = findHost; // waits for as long as it takes
    this.#endHost = endHost;
    this.#send = send;
    this.#worktrees = path.join(dataDir, 'worktrees');
    this.#trackers = path.join(dataDir, 'trackers');
    this.#hooks = new HookServer(dataDir, (...event) => this.#hookEvent(...event));
    this.#store = new SessionStore(path.join(dataDir, 'sessions.json'));
    this.#groups = new Groups(path.join(dataDir, 'groups.json'), groups => send('groups:changed', groups));
  }

  #host() {
    this.#hostPromise ??= this.#openHost().then(host => this.#use(host)).catch(err => { this.#hostPromise = null; throw err; });
    return this.#hostPromise;
  }

  async #use(host) {
    host.keepRunning(this.#keepsRunning);
    const ended = new Set();
    host.on('exit', id => ended.add(id));
    host.on('started', (id, pid) => this.#byId.get(id)?.started(pid));
    host.on('data', (id, data) => this.#byId.get(id)?.output(data));
    host.on('exit', (id, exitCode) => this.#byId.get(id)?.exited(exitCode));
    host.on('lost', () => {
      this.#hostPromise = null;
      for (const session of this.#byId.values()) session.exited(-1);
    });
    // Every program that runs must be in the list, where the user can see and end it.
    for (const { id, pid, info: atStart } of host.running) {
      const info = this.#store.get(id) ?? atStart; // the store has a later name and conversation, but keeps only so many
      if (!info) { host.kill(id); continue; } // not started by a session
      const tracker = await continueTracking(info, this.#trackerDir(id));
      if (ended.has(id)) { await tracker.dispose(); continue; }
      info.trackedFromRestart = !tracker.isContinued;
      try { this.#store.save(info); } catch (err) { console.error('the list of sessions was not saved:', err.message); } // the next save has it
      const session = this.#add(info, tracker, host);
      session.continue(pid, host.running.filter(other => other.id !== id && other.info).map(other => other.info.root));
      if (this.#isShown) await this.#show(session);
    }
    return host;
  }

  keepRunning(value) {
    this.#keepsRunning = value;
    this.#hostPromise?.then(host => host.keepRunning(value)).catch(() => {}); // a host that failed to open runs nothing
  }

  #trackerDir(id) { return path.join(this.#trackers, id); }

  #add(info, tracker, host) {
    const session = new Session({
      info, tracker, trackerDir: this.#trackerDir(info.id), host, send: this.#send,
      peers: () => [...this.#byId.values()], remember: i => this.#store.save(i),
    });
    this.#byId.set(info.id, session);
    return session;
  }

  // Call once at startup, before the window opens. Finds the sessions that kept running while the app was closed.
  // If their host does not answer, the window opens without them, says so, and lists them once it does.
  async reattach() {
    const trackers = await fs.promises.readdir(this.#trackers).catch(() => []); // before any session can start
    const found = this.#findHost();
    let timer;
    const isLate = await Promise.race([found.then(() => false), new Promise(resolve => { timer = setTimeout(resolve, ANSWER_MS, true); })]);
    clearTimeout(timer);
    if (!isLate) return this.#continue(await found, trackers);
    this.#isUnanswered = true;
    found.then(async host => {
      if (this.#closing) return host?.close();
      this.#isUnanswered = false;
      await this.#continue(host, trackers);
      this.#publishUnanswered();
      this.#publishPrevious();
    }).catch(err => console.error('sessions were not found again:', err.message));
  }

  #publishUnanswered() { this.#send('host:unanswered', { isUnanswered: this.#isUnanswered }); }

  // Ends the agents of a PTY host that does not answer.
  async endUnanswered() { if (this.#isUnanswered) await this.#endHost(); }

  async #continue(host, trackers) {
    if (host) {
      this.#hostPromise = this.#use(host);
      await this.#hostPromise;
      await this.#hooks.open(); // their hooks still use the address they were started with
    }
    for (const id of trackers) {
      if (!this.#byId.has(id)) await fs.promises.rm(this.#trackerDir(id), { recursive: true, force: true }).catch(err => console.error('cleanup failed', err.message));
    }
    this.#endGroups(group => !this.#hasOpen(group));
  }

  async #show(session) {
    await session.show();
    this.#plans.watch(session.info.shell); // not earlier, or its first findings would have no window to arrive in
  }

  // For a window that has just loaded.
  async showAll() {
    this.#isShown = true;
    this.#publishUnanswered();
    for (const session of [...this.#byId.values()]) await this.#show(session);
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
    this.#groups.takeOut(id);
    this.#publishPrevious();
  }

  get groups() { return this.#groups; }

  #hasOpen(group) { return group.sessions.some(id => this.#byId.has(id)); }

  // Groups are only for open sessions. A failure here must not stop a session from closing.
  #endGroups(isOver) {
    try { this.#groups.removeWhere(isOver); } catch (err) { console.error('groups were not saved:', err.message); }
  }

  // Moves a session into a group of its project, or out of its group when `groupId` is null.
  moveToGroup(id, groupId) {
    if (!groupId) return this.#groups.takeOut(id);
    if (this.#groups.get(groupId).project !== this.#byId.get(id)?.info.project) throw new Error('A group only holds sessions of its own project');
    this.#groups.add(groupId, id);
  }

  // The repo or folder a session in `root` is listed under. In another session's worktree, that is the repo it was made from.
  #projectOf(root) {
    const isSame = (a, b) => path.relative(a, b) === '';
    const known = [...[...this.#byId.values()].map(s => s.info), ...this.#store.list()];
    return known.find(s => s.project && isSame(s.root, root) && !isSame(s.project, root))?.project ?? root;
  }

  // Continues a closed session's conversation, or starts its agent again when the agent cannot do that.
  async resume(id, shell) {
    const record = this.#store.get(id);
    if (!record || this.#byId.has(id)) throw new Error('This session is no longer in the list');
    const { agent, command, cwd, conversation } = record;
    const launch = canResume(conversation) ? resumeCommand(record, conversation) : command;
    const info = await this.create({ agentId: agent.id, command, folder: cwd, isolate: false, shell }, { record, launch });
    try { this.forget(id); } catch (err) { // the program runs, so it must be shown. The next save leaves the old one out
      console.error('the list of sessions was not saved:', err.message);
      this.#publishPrevious();
    }
    return info;
  }

  async create({ agentId, command, folder, isolate, shell }, { record, launch = command } = {}) {
    if (this.#isUnanswered) throw new Error('Agents that were left running do not answer yet. Wait for them, or end them, to start a session');
    if (!folder || !fs.existsSync(folder)) throw new Error(`Folder not found: ${folder}`);
    const { id: agent, name, icon } = findAgent(agentId, command);
    const real = oneWslName(fs.realpathSync.native(folder)); // short names and links would not match git's paths
    const info = {
      id: crypto.randomUUID(), agent: { id: agent, name, icon }, command, shell,
      folder, root: real, cwd: real, name: '', named: false, project: null, mode: 'snapshot', branch: null, worktree: null, baseBranch: null, truncated: false,
      conversation: null, startedAt: Date.now(),
    };
    if (record) for (const kept of ['name', 'named', 'folder', 'project', 'worktree', 'baseBranch', 'pullRequest', 'conversation']) info[kept] = record[kept];

    // Without isolation, a repo git will not open can still be tracked as a plain folder.
    const repo = await repoRoot(real).catch(err => { if (isolate) throw err; return null; });
    info.project ??= this.#projectOf(repo ?? real);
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
          info.worktree = info.root = fs.realpathSync.native(dir); // the data folder may be a link
          info.baseBranch = await currentBranch(repo);
          info.cwd = path.join(info.root, path.relative(repo, real));
          fs.mkdirSync(info.cwd, { recursive: true }); // the folder may not be committed yet
        }
        info.branch = await currentBranch(info.root).catch(() => null);
      }
      const dir = this.#trackerDir(info.id);
      const tracker = await (repo ? trackGit(info.root, dir) : trackSnapshot(info.root, dir));
      undo.push(() => tracker.dispose());
      info.truncated = Boolean(tracker.truncated);

      const host = await this.#host();
      await this.#hooks.open();
      // closeAll has already listed the sessions to close. Nothing may be awaited between this and the spawn.
      if (this.#closing) throw new Error('AgentTerm is closing');
      info.name ||= firstName(info, new Set([...this.#byId.values()].map(s => s.info.name)));
      const session = this.#add(info, tracker, host);
      undo.push(() => this.close(info.id));
      if (record) { // before the program starts, because a failure here must not leave it running unseen
        this.#groups.replace(record.id, info.id);
        undo.push(() => this.#groups.replace(info.id, record.id));
      }
      const env = { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor', AGENTTERM_HOOKS: this.#hooks.address(info.id) ?? '' };
      delete env.ELECTRON_RUN_AS_NODE;
      await session.start({ command: launch, env });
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
    const projects = new Set([...this.#byId.values()].map(s => s.info.project));
    this.#endGroups(group => !projects.has(group.project) || (group.sessions.includes(id) && !this.#hasOpen(group)));
    this.#publishPrevious();
  }

  // Ends every session. The app stops after this.
  async closeAll() {
    await this.#stop(id => this.close(id));
    await this.endUnanswered();
  }

  // Leaves running sessions to the PTY host, where the next start finds them. The app stops after this.
  // Needs keepRunning(true), or the host ends them.
  detachAll() { return this.#stop((id, session) => (session.isRunning ? session.detach() : this.close(id))); }

  async #stop(leave) {
    this.#closing = true;
    this.#plans.stop();
    this.#hooks.close();
    if (!this.#hostPromise) return;
    const host = await this.#hostPromise;
    await Promise.allSettled([...this.#byId].map(([id, session]) => leave(id, session)));
    await host.close();
  }
}

module.exports = { Sessions };
