const { contextBridge, ipcRenderer } = require('electron');

const EVENTS = new Set(['pty:data', 'pty:exit', 'session:changes', 'session:named', 'session:previous', 'session:pullRequest', 'session:reattached', 'session:plans', 'session:status', 'session:usage']);

contextBridge.exposeInMainWorld('api', {
  listShells: () => ipcRenderer.invoke('shells:list'),
  detectAgents: shellKind => ipcRenderer.invoke('agents:detect', shellKind),
  defaults: () => ipcRenderer.invoke('app:defaults'),
  pickFolder: defaultPath => ipcRenderer.invoke('dialog:pickFolder', defaultPath),
  listPresets: () => ipcRenderer.invoke('presets:list'),
  savePreset: (preset, previous) => ipcRenderer.invoke('presets:save', { preset, previous }),
  removePreset: name => ipcRenderer.invoke('presets:remove', name),
  settings: () => ipcRenderer.invoke('settings:all'),
  keepAgentsRunning: value => ipcRenderer.invoke('settings:keepAgentsRunning', value),
  hookAgents: () => ipcRenderer.invoke('hooks:agents'),
  planHooks: agent => ipcRenderer.invoke('hooks:plan', agent),
  applyHooks: (agent, shown) => ipcRenderer.invoke('hooks:apply', { agent, shown }),
  createSession: opts => ipcRenderer.invoke('session:create', opts),
  showAllSessions: () => ipcRenderer.invoke('session:showAll'),
  endSessionsAndQuit: () => ipcRenderer.send('app:endSessions'),
  previousSessions: () => ipcRenderer.invoke('session:previous'),
  resumeSession: id => ipcRenderer.invoke('session:resume', id),
  forgetSession: id => ipcRenderer.invoke('session:forget', id),
  killSession: id => ipcRenderer.invoke('session:kill', id),
  renameSession: (id, name) => ipcRenderer.invoke('session:rename', { id, name }),
  saveFile: (id, ref, text, expected) => ipcRenderer.invoke('session:save', { id, ref, text, expected }),
  draftPullRequest: id => ipcRenderer.invoke('pullRequest:draft', id),
  createPullRequest: (id, form) => ipcRenderer.invoke('pullRequest:create', { id, form }),
  getFile: (id, ref) => ipcRenderer.invoke('session:file', { id, ref }),
  findLinks: (id, text) => ipcRenderer.invoke('session:links', { id, text }),
  linkedFile: (id, fromUrl, href) => ipcRenderer.invoke('session:linkedFile', { id, fromUrl, href }),
  refresh: id => ipcRenderer.invoke('session:refresh', id),
  reveal: p => ipcRenderer.invoke('shell:reveal', p),
  openExternal: url => ipcRenderer.send('shell:openExternal', url),
  write: (id, data) => ipcRenderer.send('pty:write', { id, data }),
  resize: (id, cols, rows) => ipcRenderer.send('pty:resize', { id, cols, rows }),
  toggleDevTools: () => ipcRenderer.send('win:devtools'),
  on: (channel, fn) => {
    if (EVENTS.has(channel)) ipcRenderer.on(channel, (_e, payload) => fn(payload));
  },
});
