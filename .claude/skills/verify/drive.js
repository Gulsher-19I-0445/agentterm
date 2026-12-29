#!/usr/bin/env node
// Drives a throwaway copy of AgentTerm with real mouse and keyboard events, over Chromium's DevTools port.
// Run it with no arguments for the command list. SKILL.md explains when to use each one.

const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const APP = path.resolve(__dirname, '..', '..', '..', 'app');
const { PtyHost } = require(path.join(APP, 'host', 'client'));
const { rerunHidden } = require(path.join(APP, 'test', 'app', 'hidden'));

const USAGE = `node drive.js <command> [--run NAME]        NAME defaults to "default"
  launch [--show]                          start the app on a new demo repo; prints its paths. On Windows it is
                                           on a hidden desktop, unless --show puts it on the screen
  restart [--crash]                        close the window, or end the app's process, and open the app again
  doctor                                   read-only: is this instance worth driving?
  session AGENT [--command C] [--isolate]  start a session through the New Agent Session dialog
  click SELECTOR [--text T] [--ctrl]       click the first visible match (containing T)
  select SELECTOR [--text T]               triple-click the first visible match, which selects its paragraph
  click-term TEXT [--ctrl]                 click TEXT where it is shown in the active terminal
  fill SELECTOR VALUE                      replace an input's value by typing
  type TEXT [--enter]                      type into whatever has focus
  press KEYS                               for example Ctrl+Shift+N, Escape, Enter
  read SELECTOR | term                     print the visible text
  wait SELECTOR|term REGEX [--timeout MS]  wait for the visible text to match (default 10000)
  evidence NAME                            save NAME.png and NAME.txt
  stop                                     close the app and delete its data; keeps the evidence`;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, ms, what) {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out after ${ms} ms waiting for ${what}`);
    await sleep(50);
  }
}

// ---------- the run's folder ----------

function runPaths(name) {
  if (!/^[\w-]+$/.test(name)) throw new Error('A run name may only hold letters, digits, _ and -');
  const base = path.join(fs.realpathSync.native(os.tmpdir()), 'agentterm-verify', name);
  const scratch = path.join(base, 'scratch');
  return { base, scratch, evidence: path.join(base, 'evidence'), state: path.join(scratch, 'run.json'), profile: path.join(scratch, 'profile'), repo: path.join(scratch, 'demo repo'), claude: path.join(scratch, 'claude'), copilot: path.join(scratch, 'copilot'), codex: path.join(scratch, 'codex') };
}

function makeRepo(repo) {
  const write = (rel, text) => { const file = path.join(repo, rel); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repo, stdio: 'ignore' });
  write('src/app.js', 'const one = 1;\nconst two = 2;\nconst three = 3;\n');
  write('docs/plan.md', fs.readFileSync(path.join(APP, 'test', 'app', 'plan.md')));
  write('docs/logo.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
  write('page.html', '<h1>Page</h1>');
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  write('src/before.js', 'edited before the session\n');
}

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

function newestSource(dir = APP) {
  return Math.max(...fs.readdirSync(dir, { withFileTypes: true }).filter(e => !['node_modules', 'test'].includes(e.name))
    .map(e => (e.isDirectory() ? newestSource(path.join(dir, e.name)) : fs.statSync(path.join(dir, e.name)).mtimeMs)));
}

// ---------- the page ----------

async function connect(paths) {
  const [port] = fs.readFileSync(path.join(paths.profile, 'DevToolsActivePort'), 'utf8').split('\n');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const appUrl = pathToFileURL(path.join(APP, 'renderer', 'index.html')).href.toLowerCase();
  const target = targets.find(t => t.type === 'page' && t.url.toLowerCase() === appUrl);
  if (!target) throw new Error(`Port ${port} does not show ${appUrl}`);
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('DevTools refused the connection')); });
  let nextId = 0;
  const waiting = new Map();
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data);
    if (!waiting.has(id)) return;
    const { resolve, reject } = waiting.get(id);
    waiting.delete(id);
    if (error) reject(new Error(error.message)); else resolve(result);
  };
  socket.onclose = () => { for (const { reject } of waiting.values()) reject(new Error('The app closed')); };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    waiting.set(++nextId, { resolve, reject });
    socket.send(JSON.stringify({ id: nextId, method, params }));
  });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true }); // runs side by side must not fight over focus
  return { send, close: () => socket.close() };
}

async function evaluate(page, fn, ...args) {
  const { result, exceptionDetails } = await page.send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
  return result.value;
}

function visibleText(page, target) {
  return evaluate(page, selector => {
    if (selector === 'term') return [...document.querySelectorAll('.term-pane.active .xterm-rows > div')].map(row => row.textContent.replace(/\u00a0/g, ' ').trimEnd()).join('\n').trimEnd();
    return [...document.querySelectorAll(selector)].filter(el => el.checkVisibility()).map(el => (el.matches('select') ? el.selectedOptions[0].text : el.value ?? el.innerText)).join('\n').replace(/\u00a0/g, ' ');
  }, target);
}

// ---------- mouse and keyboard ----------

const mouse = (page, type, { x, y }, ctrl, clickCount = 1) => page.send('Input.dispatchMouseEvent', { type, x, y, modifiers: ctrl ? 2 : 0, ...(type === 'mouseMoved' ? {} : { button: 'left', clickCount }) });

async function clickAt(page, point, ctrl, times = 1) {
  for (let count = 1; count <= times; count++) {
    await mouse(page, 'mousePressed', point, ctrl, count);
    await mouse(page, 'mouseReleased', point, ctrl, count);
  }
}

const locate = (page, selector, text) => evaluate(page, (selector, text) => {
  const matches = [...document.querySelectorAll(selector)].filter(el => !text || el.textContent.includes(text));
  const target = matches.find(el => el.checkVisibility()) || matches[0];
  if (!target) return null;
  target.scrollIntoView({ block: 'nearest' });
  const centre = el => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, shown: r.width > 0 && r.height > 0 }; };
  const point = centre(target);
  const hit = document.elementFromPoint(point.x, point.y);
  const row = target.closest('.row, .tab');
  return { ...point, row: row && centre(row), covered: hit && !target.contains(hit) && !hit.contains(target) ? hit.outerHTML.slice(0, 80) : null };
}, selector, text);

async function click(page, selector, { text, ctrl, times } = {}) {
  const what = `${selector}${text ? ` containing "${text}"` : ''}`;
  let problem = 'does not exist';
  const point = await until(async () => {
    const found = await locate(page, selector, text);
    if (!found) return null;
    if (found.shown && !found.covered) return found;
    problem = found.shown ? `is covered by ${found.covered}` : 'is not visible';
    if (found.row?.shown) await mouse(page, 'mouseMoved', found.row); // a row's buttons appear when the mouse is over it
    return null;
  }, 5000, what).catch(err => { throw new Error(`${err.message}: it ${problem}`); });
  await mouse(page, 'mouseMoved', point, ctrl);
  await clickAt(page, point, ctrl, times);
}

async function clickTerminal(page, text, ctrl) {
  const point = await evaluate(page, text => {
    const pane = document.querySelector('.term-pane.active');
    const rows = [...pane.querySelectorAll('.xterm-rows > div')];
    // The last match: the first is usually the command that printed it.
    const row = rows.findLast(r => r.textContent.replace(/\u00a0/g, ' ').includes(text));
    if (!row) return null;
    const at = row.textContent.replace(/\u00a0/g, ' ').indexOf(text) + Math.floor(text.length / 2);
    const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    let before = 0;
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (at < before + node.length) {
        const range = document.createRange();
        range.setStart(node, at - before);
        range.setEnd(node, at - before + 1);
        const box = range.getBoundingClientRect();
        const other = (row.previousElementSibling || row.nextElementSibling).getBoundingClientRect();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2, otherRow: other.y + other.height / 2 };
      }
      before += node.length;
    }
  }, text);
  if (!point) throw new Error(`"${text}" is not on screen in the active terminal`);
  await mouse(page, 'mouseMoved', { x: point.x, y: point.otherRow }, ctrl); // arrive from another row, or xterm does not look again
  await sleep(100);
  await mouse(page, 'mouseMoved', point, ctrl);
  // Links are looked up when the mouse arrives.
  const isLink = await until(() => evaluate(page, () => document.querySelector('.term-pane.active').title === 'Ctrl+click to open'), 2000, 'a link').catch(() => false);
  await clickAt(page, point, ctrl);
  return isLink ? 'It is a link.' : 'It is not a link.';
}

const KEYS = {
  Enter: { code: 'Enter', vk: 13, text: '\r' }, Escape: { code: 'Escape', vk: 27 }, Tab: { code: 'Tab', vk: 9 }, Backspace: { code: 'Backspace', vk: 8 },
  ArrowUp: { code: 'ArrowUp', vk: 38 }, ArrowDown: { code: 'ArrowDown', vk: 40 }, PageUp: { code: 'PageUp', vk: 33 }, PageDown: { code: 'PageDown', vk: 34 }, F12: { code: 'F12', vk: 123 },
};
const MODIFIERS = { Alt: 1, Ctrl: 2, Shift: 8 };

async function press(page, keys) {
  const parts = keys.split('+');
  const name = parts.pop();
  const unknown = parts.find(p => !MODIFIERS[p]);
  const key = KEYS[name] || (/^[A-Z]$/.test(name) && { code: `Key${name}`, vk: name.charCodeAt(0) }) || (/^\d$/.test(name) && { code: `Digit${name}`, vk: name.charCodeAt(0) });
  if (unknown || !key) throw new Error(`Unknown key in "${keys}". Use Ctrl, Shift or Alt with A-Z, 0-9 or ${Object.keys(KEYS).join(', ')}`);
  if (/^(Ctrl\+(Shift\+)?)[CVX]$/.test(keys)) throw new Error('This would read or replace the user\'s clipboard. npm run test:app covers copy and paste');
  const modifiers = parts.reduce((sum, p) => sum | MODIFIERS[p], 0);
  const event = { modifiers, key: KEYS[name] ? name : parts.includes('Shift') ? name : name.toLowerCase(), code: key.code, windowsVirtualKeyCode: key.vk };
  await page.send('Input.dispatchKeyEvent', { type: key.text && !modifiers ? 'keyDown' : 'rawKeyDown', ...(key.text && !modifiers ? { text: key.text } : {}), ...event });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
}

async function type(page, text) {
  for (const char of text) {
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', text: char, unmodifiedText: char, key: char });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: char });
  }
}

async function fill(page, selector, value) {
  await click(page, selector);
  await press(page, 'Ctrl+A');
  await press(page, 'Backspace');
  await type(page, value);
  const actual = await evaluate(page, selector => document.querySelector(selector).value, selector);
  if (actual !== value) throw new Error(`${selector} holds "${actual}"`);
}

// ---------- commands ----------

async function launch(paths, { show = false }) {
  if (fs.existsSync(paths.state)) throw new Error(`This run already exists. Stop it first, or pick another --run name`);
  fs.rmSync(paths.scratch, { recursive: true, force: true });
  fs.mkdirSync(paths.scratch, { recursive: true });
  fs.mkdirSync(paths.evidence, { recursive: true });
  makeRepo(paths.repo);
  try { await openApp(paths, show, () => /New Shell session/.test(document.querySelector('#welcome')?.innerText)); }
  catch (err) { await stop(paths); throw err; }
  const { pid } = JSON.parse(fs.readFileSync(paths.state, 'utf8'));
  return `Ready. pid ${pid}\nrepo      ${paths.repo}\nprofile   ${paths.profile}\nclaude    ${paths.claude}\ncopilot   ${paths.copilot}\nevidence  ${paths.evidence}`;
}

async function openApp(paths, show, isReady) {
  fs.rmSync(path.join(paths.profile, 'DevToolsActivePort'), { force: true }); // names the port of the last run
  const env = { ...process.env, AGENTTERM_DEBUG: '1', CLAUDE_CONFIG_DIR: paths.claude, COPILOT_HOME: paths.copilot, CODEX_HOME: paths.codex }; // not the user's own agents
  for (const name of ['ELECTRON_RUN_AS_NODE', 'AGENTTERM_SCRIPT', 'AGENTTERM_SCREENSHOT']) delete env[name];
  const log = fs.openSync(path.join(paths.evidence, 'app.log'), 'a');
  const child = spawn(require(path.join(APP, 'node_modules', 'electron')), [
    '-r', path.join(APP, 'test', 'app', 'no-browser.js'), APP, `--user-data-dir=${paths.profile}`, '--remote-debugging-port=0',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  ], { env, cwd: paths.repo, detached: true, stdio: ['ignore', log, log] });
  await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
  child.unref();
  fs.writeFileSync(paths.state, JSON.stringify({ pid: child.pid, startedAt: Date.now(), show }));
  const ready = async () => {
    if (!alive(child.pid)) throw new Error(`The app exited. See ${path.join(paths.evidence, 'app.log')}`);
    const page = await connect(paths).catch(() => null);
    if (!page) return false;
    try { return await evaluate(page, isReady); } finally { page.close(); }
  };
  await until(ready, 40000, 'the app to load');
}

async function restart(paths, { crash }) {
  const show = isShown(paths);
  const how = await closeApp(paths, crash);
  await openApp(paths, show, () => /agent CLIs detected/.test(document.querySelector('#statusRight')?.innerText) || Boolean(document.querySelector('#sessionList [data-id]')));
  return `${how} It is open again.`;
}

const isShown = paths => fs.existsSync(paths.state) && JSON.parse(fs.readFileSync(paths.state, 'utf8')).show;

async function doctor(paths) {
  if (!fs.existsSync(paths.state)) throw new Error('No such run. Use launch');
  const { pid, startedAt } = JSON.parse(fs.readFileSync(paths.state, 'utf8'));
  const results = [['process is running', alive(pid)], ['app source is unchanged since launch', newestSource() < startedAt]];
  const page = await connect(paths).catch(() => null);
  results.push(['window shows this checkout', Boolean(page)]);
  if (page) {
    results.push(['window finished loading', await evaluate(page, () => document.querySelectorAll('#welcome .link-row').length > 0)]);
    const sessions = await evaluate(page, () => document.querySelectorAll('#sessionList .session-row').length);
    page.close();
    if (sessions) {
      const host = await PtyHost.find(paths.profile).catch(() => null);
      results.push(['PTY host answers', Boolean(host)]);
      await host?.close();
    }
  }
  const report = results.map(([name, ok]) => `${ok ? 'ok  ' : 'FAIL'} ${name}`).join('\n');
  if (results.some(([, ok]) => !ok)) throw new Error(`Not worth driving\n${report}`);
  return report;
}

async function session(page, agent, { command, isolate = false }) {
  const rows = () => evaluate(page, () => document.querySelectorAll('#sessionList .session-row').length);
  const before = await rows();
  await press(page, 'Ctrl+Shift+N');
  await click(page, `#agentPicker [data-agent="${agent}"]`);
  if (command !== undefined) await fill(page, '#commandInput', command);
  if (await evaluate(page, () => document.querySelector('#isolateInput').checked) !== isolate) await click(page, '#isolateInput');
  await click(page, '#startBtn');
  await until(async () => {
    const error = await visibleText(page, '#dialogError');
    if (error) throw new Error(`The dialog says: ${error}`);
    return await rows() > before && !await visibleText(page, '#newSessionDialog');
  }, 30000, 'the session to start');
  return visibleText(page, '#sessionList .session-row.selected');
}

async function evidence(page, paths, name) {
  if (!/^[\w-]+$/.test(name)) throw new Error('An evidence name may only hold letters, digits, _ and -');
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
  const file = path.join(paths.evidence, name);
  fs.writeFileSync(`${file}.png`, Buffer.from(data, 'base64'));
  const panels = { SESSIONS: '#sessionList', CHANGES: '#changeList', ARTIFACTS: '#artifactList', TERMINAL: 'term', 'OUTPUT TABS': '#outTabs', BREADCRUMBS: '#breadcrumbs', OUTPUT: '.out-view.active', STATUS: '#statusbar', DIALOG: '#newSessionDialog' };
  let text = '';
  for (const [title, target] of Object.entries(panels)) text += `== ${title}\n${await visibleText(page, target)}\n\n`;
  fs.writeFileSync(`${file}.txt`, text);
  return `${file}.png\n${file}.txt`;
}

async function closeApp(paths, crash = false) {
  const { pid } = JSON.parse(fs.readFileSync(paths.state, 'utf8'));
  const page = await connect(paths).catch(() => null);
  if (!page) return 'It was not running.'; // only a window that is ours is closed, so a reused process id is never touched
  if (crash) { page.close(); process.kill(pid); await until(() => !alive(pid), 15000, 'exit'); return 'It was ended.'; }
  await evaluate(page, () => { setTimeout(() => window.close()); }).catch(() => {}); // it may close before it answers
  page.close();
  return until(() => !alive(pid), 15000, 'exit').then(() => 'It closed by itself.', () => { process.kill(pid); return 'It did not close, so it was ended.'; });
}

async function stop(paths) {
  if (!fs.existsSync(paths.state)) return 'Nothing to stop.';
  const how = await closeApp(paths);
  const host = await PtyHost.find(paths.profile).catch(() => PtyHost.end(paths.profile)); // it exits by itself 10 s after its last PTY and client are gone
  if (host) {
    host.running.forEach(({ id }) => host.kill(id));
    await host.close();
  }
  fs.rmSync(paths.scratch, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 });
  return `${how}${host?.running.length ? ` Ended ${host.running.length} leftover session(s).` : ''}\nEvidence kept in ${paths.evidence}`;
}

const IN_PAGE = {
  session: (page, [agent], options) => session(page, agent, options),
  click: (page, [selector], options) => click(page, selector, options),
  select: (page, [selector], { text }) => click(page, selector, { text, times: 3 }),
  'click-term': (page, [text], { ctrl }) => clickTerminal(page, text, ctrl),
  fill: (page, [selector, value]) => fill(page, selector, value),
  type: async (page, [text], { enter }) => { await type(page, text); if (enter) await press(page, 'Enter'); },
  press: (page, [keys]) => press(page, keys),
  read: async (page, [target]) => await visibleText(page, target) || '(nothing visible)',
  wait: async (page, [target, pattern], { timeout = 10000 }) => {
    const regex = new RegExp(pattern, 'm');
    let text = '';
    const start = Date.now();
    await until(async () => regex.test(text = await visibleText(page, target)), Number(timeout), pattern)
      .catch(() => { throw new Error(`Timed out after ${timeout} ms waiting for /${pattern}/ in ${target}. It shows:\n${text}`); });
    return `Matched after ${Date.now() - start} ms.`;
  },
  evidence: (page, [name], _options, paths) => evidence(page, paths, name),
};
const WHOLE_RUN = { launch, restart, doctor, stop };
const ARITY = { session: 1, click: 1, select: 1, 'click-term': 1, fill: 2, type: 1, press: 1, read: 1, wait: 2, evidence: 1, launch: 0, restart: 0, doctor: 0, stop: 0 };

function parse(argv) {
  const flags = new Set(['ctrl', 'enter', 'isolate', 'crash', 'show']);
  const values = new Set(['run', 'text', 'command', 'timeout']);
  const args = [];
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i].startsWith('--') ? argv[i].slice(2) : null;
    if (flags.has(name)) options[name] = true;
    else if (values.has(name)) options[name] = argv[++i];
    else args.push(argv[i]);
  }
  const [command, ...rest] = args;
  return { command, args: rest, options };
}

(async () => {
  const { command, args, options } = parse(process.argv.slice(2));
  if (ARITY[command] !== args.length) { console.error(USAGE); process.exitCode = 2; return; }
  const paths = runPaths(options.run || 'default');
  if ((command === 'launch' && !options.show) || (command === 'restart' && !isShown(paths))) {
    const exitCode = rerunHidden({ endLeftovers: false }); // the app outlives this command
    if (exitCode !== null) { process.exitCode = exitCode; return; }
  }
  let outcome;
  try {
    if (WHOLE_RUN[command]) outcome = await WHOLE_RUN[command](paths, options);
    else {
      if (!fs.existsSync(paths.state)) throw new Error('No such run. Use launch');
      const page = await connect(paths);
      try { outcome = await IN_PAGE[command](page, args, options, paths); } finally { page.close(); }
    }
    console.log(outcome || 'ok');
  } catch (err) {
    outcome = `FAILED ${err.message}`;
    console.error(outcome);
    process.exitCode = 1;
  }
  if (fs.existsSync(paths.evidence)) {
    fs.appendFileSync(path.join(paths.evidence, 'actions.log'), `${new Date().toISOString()} ${process.argv.slice(2).map(a => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}\n${String(outcome || 'ok').replace(/^/gm, '    ')}\n`);
  }
})();
