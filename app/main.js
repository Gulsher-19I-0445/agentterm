// AgentTerm main process: the window and its IPC. Sessions live in lib/, PTYs in the host/ process.

const { app, BrowserWindow, ipcMain, dialog, session, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const { AGENTS } = require('./lib/agents');
const { applyHooks, hookAgents, planHooks } = require('./lib/hook-setup');
const { Presets } = require('./lib/presets');
const { Sessions } = require('./lib/sessions');
const { Settings } = require('./lib/settings');
const { detectShells, installedBins } = require('./lib/shells');
const { PtyHost } = require('./host/client');

const isWin = process.platform === 'win32';

// The app's first name. Its data folder stays in use, because sessions and worktrees hold full paths into it.
const oldData = path.join(app.getPath('appData'), 'AgentTerm POC');
if (!app.commandLine.hasSwitch('user-data-dir') && fs.existsSync(oldData)) app.setPath('userData', oldData);

let win = null;
let endSessions = false; // whether to end the agents this time, whatever the setting says
let shellsFound = null;

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

const sessions = new Sessions({
  openHost: () => PtyHost.open(app.getPath('userData')),
  findHost: () => PtyHost.find(app.getPath('userData'), Infinity),
  endHost: () => PtyHost.end(app.getPath('userData')),
  send,
  dataDir: app.getPath('userData'),
});

const settings = new Settings(path.join(app.getPath('userData'), 'settings.json'));
sessions.keepRunning(settings.all().keepAgentsRunning);

const presets = new Presets(path.join(app.getPath('userData'), 'presets.json'));

const shells = () => (shellsFound ??= detectShells());

async function findShell(kind) {
  const shell = (await shells()).find(s => s.kind === kind);
  if (!shell) throw new Error(`The shell "${kind}" was not found on this computer`);
  return shell;
}

// For actions whose failure the user has to see.
async function attempt(action) {
  try { return { ok: true, ...await action() }; }
  catch (err) { return { ok: false, error: err.message }; }
}

function openExternal(url) {
  if (/^https?:\/\//i.test(url)) shell.openExternal(url);
}

const NOWHERE = '127.0.0.1:9'; // nothing answers there

// HTML that agents write runs its scripts in the preview. Only that page uses the app's network, so it is turned off
// for all of the app. Cancelling the page's requests would leave out calls (WebRTC) and DNS lookups.
async function setNetwork(isOn) {
  app.configureHostResolver(isOn ? { secureDnsMode: 'automatic', secureDnsServers: [] } : { secureDnsMode: 'secure', secureDnsServers: [`https://${NOWHERE}/`] });
  win.webContents.setWebRTCIPHandlingPolicy(isOn ? 'default' : 'disable_non_proxied_udp');
  await session.defaultSession.setProxy(isOn ? { mode: 'system' } : { mode: 'fixed_servers', proxyRules: NOWHERE, proxyBypassRules: '<-loopback>' });
  if (!isOn) await session.defaultSession.closeAllConnections();
}

// ---------- IPC ----------

ipcMain.handle('shells:list', async () => (await shells()).map(({ kind, name }) => ({ kind, name })));

ipcMain.handle('agents:detect', async (_e, kind) => {
  const installed = await installedBins(await findShell(kind), AGENTS.map(a => a.bin).filter(Boolean)).catch(() => []);
  return AGENTS.map(({ id, name, command, bin, icon }) => ({ id, name, command, bin, icon, installed: !bin || installed.includes(bin) }));
});

ipcMain.handle('app:defaults', () => ({ cwd: process.cwd(), home: app.getPath('home'), platform: process.platform }));

ipcMain.handle('dialog:pickFolder', async (_e, defaultPath) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'], defaultPath });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('presets:list', () => attempt(() => ({ presets: presets.list() })));
ipcMain.handle('presets:save', (_e, { preset, previous }) => attempt(() => presets.save(preset, previous)));
ipcMain.handle('presets:remove', (_e, name) => attempt(() => presets.remove(name)));

ipcMain.handle('settings:all', () => settings.all());
ipcMain.handle('settings:keepAgentsRunning', (_e, value) => attempt(() => {
  settings.set('keepAgentsRunning', value);
  sessions.keepRunning(value);
}));

ipcMain.handle('hooks:agents', () => hookAgents());
ipcMain.handle('hooks:plan', (_e, agent) => attempt(() => ({ plan: planHooks(agent) })));
ipcMain.handle('hooks:apply', (_e, { agent, shown }) => attempt(() => applyHooks(agent, shown)));

ipcMain.handle('session:create', (_e, { shellKind, ...opts }) =>
  attempt(async () => ({ session: await sessions.create({ ...opts, shell: await findShell(shellKind) }) })));

ipcMain.handle('session:showAll', () => sessions.showAll());
ipcMain.on('app:endSessions', () => { endSessions = true; win.close(); });
ipcMain.handle('host:end', () => attempt(() => sessions.endUnanswered()));
ipcMain.handle('session:previous', () => sessions.previous());
ipcMain.handle('session:resume', (_e, id) =>
  attempt(async () => ({ session: await sessions.resume(id, await findShell(sessions.record(id)?.shell.kind)) })));
ipcMain.handle('session:forget', (_e, id) => sessions.forget(id));
ipcMain.handle('session:kill', (_e, id) => sessions.close(id));
ipcMain.handle('session:rename', (_e, { id, name }) => sessions.get(id)?.rename(name));
ipcMain.handle('groups:list', () => sessions.groups.list());
ipcMain.handle('groups:create', (_e, { project, name }) => attempt(() => ({ group: sessions.groups.create(project, name) })));
ipcMain.handle('groups:rename', (_e, { id, name }) => attempt(() => sessions.groups.rename(id, name)));
ipcMain.handle('groups:remove', (_e, id) => attempt(() => sessions.groups.remove(id)));
ipcMain.handle('session:moveToGroup', (_e, { id, groupId }) => attempt(() => sessions.moveToGroup(id, groupId)));
ipcMain.handle('session:refresh', (_e, id) => sessions.get(id)?.refresh());
ipcMain.handle('session:file', (_e, { id, ref }) => sessions.get(id)?.file(ref) ?? null);
ipcMain.handle('session:save', (_e, { id, ref, text, expected }) => attempt(() => sessions.get(id).save(ref, text, expected)));
ipcMain.handle('pullRequest:draft', (_e, id) => attempt(async () => ({ draft: await sessions.get(id).pullRequest.draft() })));
ipcMain.handle('pullRequest:create', (_e, { id, form }) => attempt(() => sessions.get(id).pullRequest.create(form)));
ipcMain.handle('session:links', (_e, { id, text }) => sessions.get(id)?.links(text) ?? []);
ipcMain.handle('session:linkedFile', (_e, { id, fromUrl, href }) => sessions.get(id)?.linkedFile(fromUrl, href) ?? null);
ipcMain.handle('preview:network', (_e, isOn) => setNetwork(isOn));
ipcMain.handle('shell:reveal', (_e, p) => shell.showItemInFolder(p));
ipcMain.on('shell:openExternal', (_e, url) => openExternal(url));
ipcMain.on('pty:write', (_e, { id, data }) => sessions.get(id)?.write(data));
ipcMain.on('pty:resize', (_e, { id, cols, rows }) => { if (cols > 0 && rows > 0) sessions.get(id)?.resize(cols, rows); });
ipcMain.on('win:devtools', () => win && win.webContents.toggleDevTools());

// ---------- window ----------

function createWindow() {
  win = new BrowserWindow({
    width: 1500, height: 920, minWidth: 900, minHeight: 560,
    backgroundColor: '#181818',
    title: 'AgentTerm',
    titleBarStyle: 'hidden',
    titleBarOverlay: isWin || process.platform === 'linux' ? { color: '#181818', symbolColor: '#cccccc', height: 35 } : undefined,
    trafficLightPosition: { x: 12, y: 10 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  // Rendered documents are untrusted: a link must never replace the app or open a window in it.
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-prevent-unload', e => {
    const answer = dialog.showMessageBoxSync(win, { type: 'warning', buttons: ['Close Without Saving', 'Cancel'], defaultId: 1, cancelId: 1, message: 'Some documents have unsaved edits.' });
    if (answer === 0) e.preventDefault(); // lets the window close
    else endSessions = false;
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  if (process.env.AGENTTERM_DEBUG) {
    win.webContents.on('console-message', e => console.log(`[renderer:${e.level}] ${e.message}`));
  }
  if (process.env.AGENTTERM_SCRIPT) win.webContents.once('did-finish-load', runDebugScript);
}

// Debug hook: run a script in the renderer, then optionally screenshot and quit.
async function runDebugScript() {
  try { await win.webContents.executeJavaScript(fs.readFileSync(process.env.AGENTTERM_SCRIPT, 'utf8')); }
  catch (err) { console.error('AGENTTERM_SCRIPT failed', err); }
  if (!process.env.AGENTTERM_SCREENSHOT) return;
  win.show();
  win.focus();
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const img = await win.capturePage();
      fs.writeFileSync(process.env.AGENTTERM_SCREENSHOT, img.toPNG());
      break;
    } catch (err) {
      console.error('capture failed, retrying', err.message);
      await new Promise(r => setTimeout(r, 1000));
    }
  }
  endSessions = true;
  win.close();
}

Menu.setApplicationMenu(null);

if (!app.requestSingleInstanceLock()) {
  app.quit(); // a second UI would take the first one's sessions for leftovers
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(async () => {
    await sessions.reattach();
    createWindow();
  });
  app.on('window-all-closed', async () => {
    try { await (endSessions || !settings.all().keepAgentsRunning ? sessions.closeAll() : sessions.detachAll()); } catch (err) { console.error('closing sessions failed', err.message); }
    app.quit();
  });
}
