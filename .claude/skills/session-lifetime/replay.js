// Replays the orderings behind the model's rules on the real Sessions, PtyHost and host process, with real PTYs.
// Only change tracking is replaced, by trackers that finish when told to, so that each ordering happens every time.

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const POC = path.resolve(__dirname, '..', '..', '..', 'poc');
const changes = require(path.join(POC, 'lib', 'changes'));
const gates = new Map(); // repo -> { opened, disposed }: what trackGit and dispose wait for there, if anything
changes.trackGit = async root => {
  const gate = gates.get(root);
  await gate?.opened;
  return { changes: async () => [], original: async () => ({ exists: false }), dispose: async () => { await gate?.disposed; } };
};
const { PtyHost } = require(path.join(POC, 'host', 'client'));
const { Sessions } = require(path.join(POC, 'lib', 'sessions')); // after the replacement above
const { detectShells } = require(path.join(POC, 'lib', 'shells'));

const ENDS_WITHIN_MS = 6000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const signal = () => { let fire; const promise = new Promise(resolve => { fire = resolve; }); return { promise, fire }; };

async function running(dir) {
  const host = await PtyHost.find(dir);
  if (!host) return [];
  await host.close();
  return host.running;
}

async function endsEveryAgent(dir) {
  const deadline = Date.now() + ENDS_WITHIN_MS;
  while ((await running(dir)).length) {
    if (Date.now() > deadline) return false;
    await sleep(100);
  }
  return true;
}

// Each scenario ends in a state where no agent may be running.
const SCENARIOS = {
  'closing one session ends its agent': async ({ open, start }) => {
    const app = open();
    const { id } = await start(app);
    await app.close(id);
  },
  'closing the window ends every agent': async ({ open, start }) => {
    const app = open();
    await start(app);
    await start(app);
    await app.closeAll();
  },
  'agents left by a crashed app end at the next start': async ({ dir, open, shell }) => {
    const crashed = await PtyHost.open(dir);
    await crashed.spawn({ id: 'left', cols: 80, rows: 24, env: process.env, file: shell.file, args: [], cwd: dir });
    await crashed.close();
    if (!(await running(dir)).length) throw new Error('The agent of the crashed app was not running');
    await open().endLeftovers();
  },
  'a session still starting when the window closes does not start an agent': async ({ open, start, repo }) => {
    const app = open();
    const disposed = signal();
    gates.set(repo, { disposed: disposed.promise });
    await start(app);                          // session 1 is running
    const opened = signal();
    gates.set(repo, { opened: opened.promise });
    const second = start(app).catch(() => {}); // the user starts session 2; git is still reading the repo
    await sleep(500);
    const closed = app.closeAll();             // the user closes the window; session 1's tracker is cleaning up
    await sleep(100);
    opened.fire();                             // git finishes for session 2
    await Promise.race([second, sleep(2000)]);
    disposed.fire();                           // session 1 is cleaned up, and the app quits
    await closed;
  },
};

async function runScenario(scenario, shell) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'agentterm-replay-')));
  const [dir, repo] = ['data', 'repo'].map(name => path.join(base, name));
  fs.mkdirSync(dir);
  execFileSync('git', ['init', '-q', repo]);
  const apps = [];
  const open = () => apps[apps.push(new Sessions({ openHost: () => PtyHost.open(dir), findHost: () => PtyHost.find(dir), send: () => {}, worktreesDir: path.join(dir, 'worktrees') })) - 1];
  const started = [];
  const start = async app => {
    const info = await app.create({ agentId: 'shell', command: '', folder: repo, isolate: false, shell });
    started.push(() => app.close(info.id));
    return info;
  };
  try {
    await scenario({ dir, repo, open, start, shell });
    return await endsEveryAgent(dir);
  } finally {
    await Promise.allSettled(started.map(close => close())); // closeAll skips a session that started too late
    await Promise.allSettled(apps.map(app => app.closeAll()));
    const host = await PtyHost.find(dir);
    if (host) { for (const id of host.running) host.kill(id); await host.close(); }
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
