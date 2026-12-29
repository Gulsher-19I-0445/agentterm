// Finds the conversations, plans and usage agents keep in their own folders, and the session each belongs to.
// An agent's adapter supplies its records: runs(since) lists the conversations it has open, as
// { id, conversation, pid, cwd, startedAt }, and files(run) lists the plan files of one of them.
// canResume(run) is there when a conversation cannot be resumed from the start, and usage(run) when the agent
// records what it used.

const fsp = require('fs').promises;
const path = require('path');
const { AGENTS } = require('./agents');
const { isInside } = require('./paths');
const { lineage, parents } = require('./processes');
const { agentHome } = require('./shells');
const { combineUsage } = require('./usage');

const POLL_MS = 1000; // agents write from any shell, and folders inside WSL cannot be watched
const RETRY_MS = 10000;
const MAX_LOOKUPS = 5; // of the session a process belongs to. A process that just started can be listed without its parents

const homeKey = shell => shell.distro || '';

const fingerprint = async file => {
  const stat = await fsp.stat(file).catch(() => null);
  return stat?.isFile() ? `${stat.size}:${stat.mtimeMs}` : null;
};

// Without a process id, the likeliest session is the one in the same folder, made for this agent, that has no
// run yet. Between sessions that all have one, a new run follows typing, so it is the last one typed in.
function likeliest(run, agentId, sessions, hasRun) {
  const rank = s => [path.relative(s.cwd, run.cwd) === '', s.agentId === agentId, !hasRun(s)].map(Number);
  const compare = (a, b) => {
    const [x, y] = [rank(a), rank(b)];
    const i = x.findIndex((value, at) => value !== y[at]);
    if (i >= 0) return y[i] - x[i];
    return hasRun(a) ? b.lastInput - a.lastInput : a.startedAt - b.startedAt;
  };
  return sessions.filter(s => s.startedAt <= run.startedAt && isInside(s.root, run.cwd)).sort(compare)[0] || null;
}

// One agent's plans in one home folder: the Windows profile, or the home of a WSL distro.
class PlanFolder {
  #agentId;
  #source;
  #tracesProcesses;
  #sessions;
  #links = new Map(); // run id -> { run, sessionId, lookups }. Kept after the agent exits, because its plans remain.

  constructor(agent, home, sessions) {
    this.#agentId = agent.id;
    this.#source = agent.records(home);
    this.#tracesProcesses = home.tracesProcesses;
    this.#sessions = sessions;
  }

  // Map of session id -> { files, conversation, usage }, with the conversation it had last.
  async read() {
    await this.#linkNewRuns();
    const found = new Map(this.#sessions().map(s => [s.id, { files: [], conversation: null, usages: new Map() }]));
    for (const { run, sessionId } of this.#links.values()) {
      const session = found.get(sessionId);
      if (!session) continue;
      session.files.push(...await this.#source.files(run));
      if (await this.#source.canResume?.(run) ?? true) session.conversation = run.conversation;
      const usage = await this.#source.usage?.(run);
      session.usages.delete(run.conversation); // the last one to run comes last
      if (usage) session.usages.set(run.conversation, usage);
    }
    for (const session of found.values()) session.usage = combineUsage([...session.usages.values()]);
    return found;
  }

  async #linkNewRuns() {
    const since = Math.min(...this.#sessions().map(s => s.startedAt));
    const runs = (await this.#source.runs(since)).filter(run => !this.#isSettled(run));
    if (!runs.length) return;
    const traced = this.#tracesProcesses && runs.some(run => run.pid);
    const parentOf = traced ? await parents(this.#sessions().map(s => s.shell)) : null;
    // Sessions are listed again here: one may have opened since.
    for (const run of runs.sort((a, b) => a.startedAt - b.startedAt)) {
      const lookups = (this.#linkOf(run)?.lookups ?? 0) + 1;
      this.#links.delete(run.id); // keeps the links in the order the runs started
      this.#links.set(run.id, { run, sessionId: this.#ownerOf(run, parentOf)?.id ?? null, lookups });
    }
  }

  #linkOf(run) {
    const link = this.#links.get(run.id);
    return link?.run.startedAt === run.startedAt ? link : null;
  }

  #isSettled(run) {
    const link = this.#linkOf(run);
    return Boolean(link) && (Boolean(link.sessionId) || !run.pid || !this.#tracesProcesses || link.lookups >= MAX_LOOKUPS);
  }

  #ownerOf(run, parentOf) {
    if (run.pid && parentOf) {
      const line = lineage(run.pid, parentOf);
      return this.#sessions().find(s => line.includes(s.pid));
    }
    const known = this.#sessions().find(({ conversation }) => conversation?.agent === this.#agentId && conversation.id === run.conversation);
    if (known) return known;
    const linked = new Set([...this.#links.values()].map(link => link.sessionId));
    return likeliest(run, this.#agentId, this.#sessions(), s => linked.has(s.id));
  }
}

class Plans {
  #sessions;
  #publish;
  #conversed;
  #used;
  #watched = new Set(); // home keys
  #seen = new Map(); // session id -> Map of agent id -> Map of file -> fingerprint
  #timers = new Set();
  #stopped = false;

  // sessions() lists { id, agentId, cwd, root, startedAt, lastInput, pid, shell, conversation }.
  // publish(id, { files, touched }) runs whenever a session's plans change.
  // conversed(id, { agent, id }) runs at every check for a session with a conversation.
  // used(id, agentName, usage) runs at every check. The usage is null when it is not known.
  constructor({ sessions, publish, conversed, used }) {
    this.#sessions = sessions;
    this.#publish = publish;
    this.#conversed = conversed;
    this.#used = used;
  }

  // Each agent has its own loop, so one that is slow or failing does not hold up the others.
  watch(shell) {
    const key = homeKey(shell);
    if (this.#watched.has(key)) return;
    this.#watched.add(key);
    const sessions = () => this.#sessions().filter(s => homeKey(s.shell) === key);
    let home = null;
    const findHome = () => (home ??= agentHome(shell).catch(err => { home = null; throw err; }));
    for (const agent of AGENTS.filter(a => a.records)) {
      let folder = null;
      this.#repeat(async () => {
        folder ??= new PlanFolder(agent, await findHome(), sessions);
        if (!sessions().length) return;
        for (const [id, { files, conversation, usage }] of await folder.read()) {
          if (conversation) this.#conversed(id, { agent: agent.id, id: conversation });
          this.#used(id, agent.name, usage);
          await this.#report(id, agent.id, files);
        }
      }, `${agent.name} plans`);
    }
  }

  stop() {
    this.#stopped = true;
    for (const timer of this.#timers) clearTimeout(timer);
  }

  #repeat(check, name, delay = POLL_MS) {
    if (this.#stopped) return;
    const timer = setTimeout(async () => {
      this.#timers.delete(timer);
      let next = POLL_MS;
      try { await check(); } catch (err) { next = RETRY_MS; console.error(`${name}: ${err.message}`); }
      this.#repeat(check, name, next);
    }, delay);
    this.#timers.add(timer);
  }

  async #report(id, agentId, files) {
    const now = new Map();
    for (const file of new Set(files)) {
      const print = await fingerprint(file);
      if (print) now.set(file, print);
    }
    const open = new Set(this.#sessions().map(s => s.id));
    for (const old of this.#seen.keys()) if (!open.has(old)) this.#seen.delete(old);
    if (!open.has(id)) return;
    if (!this.#seen.has(id)) this.#seen.set(id, new Map());
    const byAgent = this.#seen.get(id);
    const before = byAgent.get(agentId) || new Map();
    byAgent.set(agentId, now);
    const touched = [...now.keys()].filter(file => before.get(file) !== now.get(file));
    const removed = [...before.keys()].some(file => !now.has(file));
    if (touched.length || removed) this.#publish(id, { files: [...byAgent.values()].flatMap(prints => [...prints.keys()]), touched });
  }
}

module.exports = { Plans };
