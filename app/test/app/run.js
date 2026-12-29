// Drives the real app. Each *.part.js runs inside the window of its own copy of the app, on a throwaway
// repo and profile, a few at the same time. On Windows they are on a hidden desktop, unless you add --show.
// Usage: npm run test:app [-- [--show] folder for screenshots [one part's name]]

const { execFileSync, spawn } = require('child_process');
const dgram = require('dgram');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const fakeGh = require('../fake-gh');
const { rerunHidden } = require('./hidden');

const AT_ONCE = 6; // with all of them at once, the checks time out on a slower computer
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
// The windows cover each other, and Chromium slows timers in covered windows.
const UNTHROTTLED = ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'];
const read = name => fs.readFileSync(path.join(__dirname, name), 'utf8');

// A place on the network for a page to reach. Returns the page that tries, and calls reached(how) when it gets there.
async function listen(reached) {
  const tcp = net.createServer(socket => {
    reached('a connection');
    socket.on('error', () => {});
    socket.on('data', data => { reached(String(data).split(' ')[1]); socket.end('HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n'); });
  });
  const udp = dgram.createSocket('udp4').on('message', () => reached('a call'));
  await Promise.all([new Promise(resolve => tcp.listen(0, '127.0.0.1', resolve)), new Promise(resolve => udp.bind(0, '127.0.0.1', resolve))]);
  const page = read('network.html').replaceAll('TCP_PORT', tcp.address().port).replaceAll('UDP_PORT', udp.address().port);
  return { page, stop: () => { tcp.close(); udp.close(); } };
}

function makeRepo(repo, pages) {
  const write = (rel, data) => { const f = path.join(repo, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repo, stdio: 'ignore' });
  write('src/app.js', 'const one = 1;\nconst two = 2;\nconst three = 3;\n');
  write('docs/logo.png', Buffer.from(PIXEL, 'base64'));
  write('docs/plan.md', read('plan.md'));
  write('page.html', '<h1>Page</h1>');
  for (const [name, text] of Object.entries(pages)) write(name, text);
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  write('src/before.js', 'edited before the session\n');
}

async function runPart(file, shots) {
  const name = file.replace('.part.js', '');
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), `agentterm-app-${name}-`)));
  const repo = path.join(base, 'demo repo');
  let output = '';
  const blocked = await listen(how => { output += `\n] FAIL blocked.html reached the network: ${how}\n`; });
  const allowed = await listen(how => { output += `\nREACHED ${how}\n`; });
  makeRepo(repo, { 'blocked.html': blocked.page, 'allowed.html': allowed.page });
  const script = path.join(base, 'script.js');
  fs.writeFileSync(script, `(async () => {\nconst REPO = ${JSON.stringify(repo)};\nconst FAKE_AGENT = ${JSON.stringify(path.join(__dirname, '..', 'fake-agent.js'))};\n${read('helpers.js')}\nawait ${read(file)}\n})()`);
  const env = { ...process.env, AGENTTERM_DEBUG: '1', AGENTTERM_SCRIPT: script, AGENTTERM_SCREENSHOT: path.join(shots || base, `${name}.png`),
    CLAUDE_CONFIG_DIR: path.join(base, 'claude'), COPILOT_HOME: path.join(base, 'copilot'), CODEX_HOME: path.join(base, 'codex') }; // not the user's own agents
  const gh = path.join(base, 'gh');
  fs.mkdirSync(gh);
  fs.writeFileSync(path.join(gh, 'checks.json'), JSON.stringify([{ name: 'build', bucket: 'fail' }, { name: 'lint', bucket: 'pass' }]));
  fakeGh.install(gh, env);
  for (const role of ['AUTHOR', 'COMMITTER']) Object.assign(env, { [`GIT_${role}_NAME`]: 't', [`GIT_${role}_EMAIL`]: 't@t' });
  const child = spawn(require('electron'), ['-r', path.join(__dirname, 'no-browser.js'), path.join(__dirname, '..', '..'), `--user-data-dir=${path.join(base, 'profile')}`, ...UNTHROTTLED], { env });
  for (const stream of [child.stdout, child.stderr]) stream.on('data', d => { output += d; });
  const timer = setTimeout(() => { output += '\n] FAIL timed out\n'; child.kill(); }, 60000);
  return new Promise(resolve => child.on('exit', () => {
    clearTimeout(timer);
    blocked.stop();
    allowed.stop();
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    console.log(`\n${name}\n${output.trim()}`);
    // The page cannot see what the main process opened or asked, so a part lists what it expects.
    const missing = [...output.matchAll(/\] EXPECT-((?:OPENED|ASKED|REACHED) .+?)(?: \(\d.*)?\r?$/gm)].map(m => m[1]).filter(line => !output.split(/\r?\n/).includes(line));
    if (missing.length) console.log(`FAIL the app did not do this: ${missing}`);
    resolve({ passed: (output.match(/\] PASS /g) || []).length, ok: output.includes('] FINISHED') && !output.includes('] FAIL ') && !missing.length });
  }));
}

(async () => {
  const hiddenExit = process.argv.includes('--show') ? null : rerunHidden({ endLeftovers: true });
  if (hiddenExit !== null) { process.exitCode = hiddenExit; return; }
  const [shots, part] = process.argv.slice(2).filter(arg => arg !== '--show');
  const parts = fs.readdirSync(__dirname).filter(f => f.endsWith('.part.js') && (!part || f === `${part}.part.js`));
  const waiting = [...parts];
  const results = [];
  const runWaiting = async () => { while (waiting.length) results.push(await runPart(waiting.shift(), shots)); };
  await Promise.all(Array.from({ length: AT_ONCE }, runWaiting));
  const ok = results.length > 0 && results.every(r => r.ok);
  console.log(`\nApp checks ${ok ? 'passed' : 'FAILED'}: ${results.reduce((n, r) => n + r.passed, 0)} passed in ${results.length} parts`);
  process.exitCode = ok ? 0 : 1;
})();
