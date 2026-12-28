// Runs TLC on SessionLifetime.tla for one variant of the code. Needs Java 11 or later; fetches a pinned TLC once.

const { execFile, execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TLC = {
  url: 'https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar',
  sha256: '936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88',
  file: path.join(os.homedir(), '.cache', 'agentterm-tla', 'tla2tools-1.7.4.jar'),
};
const RULES = ['EndingEndsEveryAgent', 'AgentsEndWithTheApp', 'ClosedWindowStartsNothing', 'OpenWindowShowsEveryAgent'];

const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');

async function tlcJar() {
  if (fs.existsSync(TLC.file) && sha256(fs.readFileSync(TLC.file)) === TLC.sha256) return TLC.file;
  const response = await fetch(TLC.url);
  if (!response.ok) throw new Error(`Could not download TLC: HTTP ${response.status}`);
  const jar = Buffer.from(await response.arrayBuffer());
  if (sha256(jar) !== TLC.sha256) throw new Error('The downloaded TLC does not match its pinned checksum');
  fs.mkdirSync(path.dirname(TLC.file), { recursive: true });
  fs.writeFileSync(TLC.file, jar);
  return TLC.file;
}

function findJava() {
  const java = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'java') : 'java';
  try { execFileSync(java, ['-version'], { stdio: 'ignore' }); return java; }
  catch { throw new Error('Java 11 or later is needed. On Windows: winget install EclipseAdoptium.Temurin.21.JRE'); }
}

const sessionsIn = text => [...text.matchAll(/(\w+) :> "(\w+)"/g)].map(([, id, step]) => [id, step]);
const added = (before, after) => (after.match(/\bs\d\b/g) || []).filter(id => !before.includes(id));

// What each action means to someone reading poc/. `id` is the session it is about.
const STEPS = {
  StartApp: () => 'The user starts the app',
  Reattach: (_id, _message, { silent }) => (silent === 'TRUE' ? 'The PTY host does not answer in time: the window opens with a warning' : 'reattach() finishes and the window opens'),
  HostAnswers: () => 'reattach() hears from the PTY host, or finds that it is gone, and the warning goes away',
  EndUnanswered: () => 'The user ends the agents that do not answer: PtyHost.end() ends the host',
  CloseWindow: (_id, _message, { ending }) => (ending === 'TRUE' ? 'The user ends all sessions: closeAll() begins' : 'The user closes the window: detachAll() begins'),
  LeaveSessions: (_id, _message, { ending }) => (ending === 'TRUE' ? 'closeAll() closes every session in #byId' : 'detachAll() lets go of every session in #byId'),
  QuitApp: () => 'The trackers are finished, #stop() ends the socket and the app quits',
  CrashApp: () => 'The app crashes',
  StartSession: id => `The user starts session ${id}: create() waits for git and the tracker`,
  AskForHost: id => `${id}: git and the tracker are done, create() asks for the PTY host`,
  SpawnSession: id => `${id}: create() has the host. It adds ${id} to #byId and sends 'spawn', unless it refuses`,
  CloseSession: id => `The user closes session ${id}`,
  HostOpens: () => 'PtyHost.open() connects',
  HostFailsToOpen: () => 'PtyHost.open() fails',
  HostLost: () => "The UI handles 'lost'",
  HostHandlesMessage: (_id, message) => `The PTY host handles '${message[1]}' for ${message[2]}`,
  ProgramExits: id => `The program in ${id} exits by itself`,
  HostExitsUnused: () => 'The PTY host exits because it is unused',
  ChangeSetting: (_id, _message, { keep }) => `The user chooses to ${keep === 'TRUE' ? 'keep agents running' : 'end agents'} when the app closes`,
  HostEndsAbandoned: () => 'The PTY host ends every PTY, because no app is left',
  HostCrashes: () => 'The PTY host crashes',
};

// TLC's counterexample as sentences, ending with the agents that still run and the sessions the UI lists.
function readTrace(output) {
  const states = output.split(/^State \d+: /m).slice(1).map(block => ({
    action: /^<(\w+)/.exec(block)[1],
    vars: Object.fromEntries([...block.split(/^\s*$/m)[0].matchAll(/^\/\\ (\w+) = ([\s\S]*?)(?=\n\/\\ |$(?![\s\S]))/gm)].map(m => [m[1], m[2].trim()])),
  }));
  const steps = states.slice(1).map(({ action, vars }, i) => {
    const before = states[i].vars;
    const old = new Map(sessionsIn(before.create));
    const id = sessionsIn(vars.create).find(([name, step]) => old.get(name) !== step)?.[0] ?? added(vars.byId + vars.pty, before.byId + before.pty)[0];
    return STEPS[action](id, /type \|-> "(\w+)", id \|-> (\w+)/.exec(before.pipe), vars);
  });
  const { pty, stray, byId } = states.at(-1).vars;
  return [...steps, `Now: agents running ${pty}${stray === '{}' ? '' : `, and in a host nobody can reach ${stray}`}; sessions the UI lists ${byId}`];
}

// Returns { broken: rule name or null, states, steps: [sentence] }. `constants` overrides the code's own values in the .cfg.
async function checkModel({ constants = {}, rules = RULES } = {}) {
  const jar = await tlcJar();
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'agentterm-tla-'));
  try {
    fs.copyFileSync(path.join(__dirname, 'SessionLifetime.tla'), path.join(work, 'SessionLifetime.tla'));
    let cfg = fs.readFileSync(path.join(__dirname, 'SessionLifetime.cfg'), 'utf8').replace(/^INVARIANT.*\r?\n?/gm, '');
    for (const [name, value] of Object.entries(constants)) {
      const line = new RegExp(`^(\\s*${name} = ).*$`, 'm');
      if (!line.test(cfg)) throw new Error(`SessionLifetime.cfg has no constant ${name}`);
      cfg = cfg.replace(line, `$1${value}`);
    }
    fs.writeFileSync(path.join(work, 'SessionLifetime.cfg'), `${cfg}\n${rules.map(rule => `INVARIANT ${rule}`).join('\n')}\n`);
    const args = ['-Xmx1g', '-XX:+UseParallelGC', '-cp', jar, 'tlc2.TLC', '-deadlock', '-workers', '1', 'SessionLifetime'];
    const stdout = await new Promise(resolve => execFile(findJava(), args, { cwd: work, maxBuffer: 64 * 1024 * 1024 }, (_err, out) => resolve(out)));
    const broken = /Invariant (\w+) is violated/.exec(stdout)?.[1] ?? null;
    // TLC 1.7.4 can divide by zero in the statistics it prints after a complete search that found nothing.
    const complete = stdout.includes('No error has been found') || (/ArithmeticException\s*: Division by zero/.test(stdout) && /, 0 states left on queue/.test(stdout));
    if (!broken && !complete) throw new Error(`TLC failed:\n${stdout}`);
    return { broken, states: Number(/^\d+ states generated, (\d+) distinct states found/m.exec(stdout)?.[1]), steps: broken ? readTrace(stdout) : [] };
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}

module.exports = { checkModel };
