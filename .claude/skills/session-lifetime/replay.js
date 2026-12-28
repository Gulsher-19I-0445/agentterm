// Replays the orderings behind the model's rules on the real Sessions, PtyHost and host process, with real PTYs.
// Only change tracking is replaced, by trackers that finish when told to, so that each ordering happens every time.

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const POC = path.resolve(__dirname, '..', '..', '..', 'poc');
require(path.join(POC, 'test', 'hide-consoles'));
const changes = require(path.join(POC, 'lib', 'changes'));
const gates = new Map(); // repo -> { opened, disposed }: what trackGit and dispose wait for there, if anything
changes.trackGit = async (root, dir) => {
  const gate = gates.get(root);
  await gate?.opened;
  fs.mkdirSync(dir, { recursive: true });
  const finish = async () => { await gate?.disposed; };
  return { isContinued: true, changes: async () => [], original: async () => ({ exists: false }), settle: finish, dispose: finish };
};
const { PtyHost } = require(path.join(POC, 'host', 'client'));
const { Sessions } = require(path.join(POC, 'lib', 'sessions')); // after the replacement above
const { detectShells } = require(path.join(POC, 'lib', 'shells'));
const { pauseProcess } = require(path.join(POC, 'test', 'helpers'));

const ENDS_WITHIN_MS = 6000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const signal = () => { let fire; const promise = new Promise(resolve => { fire = resolve; }); return { promise, fire }; };

async function running(dir) {
  const host = await PtyHost.find(dir);
  if (!host) return [];
  await host.close();
  return host.running.map(({ id }) => id);
}

async function endsEveryAgent(dir) {
  const deadline = Date.now() + ENDS_WITHIN_MS;
  while ((await running(dir)).length) {
    if (Date.now() > deadline) return false;
    await sleep(100);
  }
  return true;
}

// The user starts session 2 and leaves while git is still reading the repo and session 1 is being left.
async function leaveWhileStarting({ open, start, repo }, leave) {
  const app = open();
  const disposed = signal();
  gates.set(repo, { disposed: disposed.promise });
  const first = await start(app);
  const opened = signal();
  gates.set(repo, { opened: opened.promise });
  const second = start(app).catch(() => {});
  await sleep(500);
  const left = leave(app);
  await sleep(100);
  opened.fire(); // git finishes for session 2
  await Promise.race([second, sleep(2000)]);
  disposed.fire(); // session 1 is finished with, and the app quits
  await left;
  return first.id;
}

const sameIds = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

// A scenario returns whether it holds, or nothing when it holds if every agent ends.
const SCENARIOS = {
  'closing one session ends its agent': async ({ open, start }) => {
    const app = open();
    const { id } = await start(app);
    await app.close(id);
  },
  'ending all sessions ends every agent': async ({ open, start }) => {
    const app = open();
    await start(app);
    await start(app);
    await app.closeAll();
  },
  'agents run on after the window closes, and the next start lists them': async ({ dir, open, start }) => {
    const app = open();
    const ids = [(await start(app)).id, (await start(app)).id];
    await app.detachAll();
    if (!sameIds(await running(dir), ids)) return false;
    const next = open();
    await next.reattach();
    const listed = ids.every(id => next.get(id));
    await next.closeAll();
    return listed && endsEveryAgent(dir);
  },
  'agents end with a crashed app, unless the user keeps them running': async ({ dir, open, start }) => {
    const app = open();
    app.keepRunning(false);
    await start(app);
    await app.detachAll(); // ends nothing itself, like a crash
    await sleep(3000); // looking earlier would be an app that goes away too
    return !(await running(dir)).length;
  },
  'agents left by a crashed app are listed at the next start': async ({ dir, open, shell, repo }) => {
    const crashed = await PtyHost.open(dir);
    crashed.keepRunning(true);
    const info = { id: 'left', agent: { id: 'shell' }, command: '', shell, root: repo, cwd: repo, mode: 'git', startedAt: Date.now() };
    await crashed.spawn({ id: 'left', info, cols: 80, rows: 24, env: process.env, file: shell.file, args: [], cwd: dir });
    await crashed.close();
    const next = open();
    await next.reattach();
    const listed = Boolean(next.get('left'));
    await next.closeAll();
    return listed && endsEveryAgent(dir);
  },
  'a host that does not answer is not replaced, and its agents are listed once it does': async ({ dir, open, start }) => {
    const first = open();
    const { id } = await start(first);
    await first.detachAll();
    const goOn = await pauseProcess(JSON.parse(fs.readFileSync(path.join(dir, 'pty-host.json'), 'utf8')).pid);
    const next = open();
    try {
      await next.reattach();
      if (next.get(id) || await start(next).then(() => true, () => false)) return false;
    } finally { await goOn(); }
    for (let tries = 0; !next.get(id) && tries < 50; tries++) await sleep(100);
    const listed = Boolean(next.get(id));
    await next.closeAll();
    return listed && endsEveryAgent(dir);
  },
  'a session still starting when all sessions end does not start an agent': async context => {
    await leaveWhileStarting(context, app => app.closeAll());
  },
  'a session still starting when the window closes does not start an agent': async context => {
    const first = await leaveWhileStarting(context, app => app.detachAll());
    return sameIds(await running(context.dir), [first]);
  },
};

async function runScenario(scenario, shell) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'agentterm-replay-')));
  const [dir, repo] = ['data', 'repo'].map(name => path.join(base, name));
  fs.mkdirSync(dir);
  execFileSync('git', ['init', '-q', repo]);
  const apps = [];
  const open = () => {
    const app = new Sessions({ openHost: () => PtyHost.open(dir), findHost: () => PtyHost.find(dir, Infinity), endHost: () => PtyHost.end(dir), send: () => {}, dataDir: dir });
    app.keepRunning(true); // or the PTY host would hide an agent that the app forgot to end
    apps.push(app);
    return app;
  };
  const started = [];
  const start = async app => {
    const info = await app.create({ agentId: 'shell', command: '', folder: repo, isolate: false, shell });
    started.push(() => app.close(info.id));
    return info;
  };
  try {
    return await scenario({ dir, repo, open, start, shell }) ?? await endsEveryAgent(dir);
  } finally {
    await Promise.allSettled(started.map(close => close())); // closeAll skips a session that started too late
    await Promise.allSettled(apps.map(app => app.closeAll()));
    const host = await PtyHost.find(dir);
    if (host) { for (const { id } of host.running) host.kill(id); await host.close(); }
    for (let attempt = 0; attempt < 50; attempt++) { // a shell that was just killed holds its folder for a moment
      try { fs.rmSync(base, { recursive: true, force: true }); break; } catch { await sleep(100); }
    }
  }
}

// Returns [{ name, holds }].
async function replay() {
  const [shell] = await detectShells();
  return Promise.all(Object.entries(SCENARIOS).map(async ([name, scenario]) => ({ name, holds: await runScenario(scenario, shell) })));
}

module.exports = { replay };
