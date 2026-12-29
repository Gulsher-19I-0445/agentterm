'use strict';
/* AgentTerm renderer.
 * Center: one terminal per agent session (the conversation).
 * Left:   sessions, files the agent changed, artifacts it produced.
 * Right:  outputs — Monaco diffs, rendered markdown, HTML and images, updated live. */

const $ = sel => document.querySelector(sel);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (name, extra = '') => `<span class="codicon codicon-${name} ${extra}"></span>`;

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

const PREVIEW_KIND = { md: 'markdown', markdown: 'markdown', html: 'html', htm: 'html', svg: 'image', png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image' };
const extOf = p => (p.includes('.') ? p.split('.').pop() : '').toLowerCase();
const kindOf = p => PREVIEW_KIND[extOf(p)] || 'text';
const baseName = p => p.split(/[\\/]/).pop();
const dirName = p => p.slice(0, Math.max(0, p.length - baseName(p).length - 1));
const CHANGE_LABEL = { A: 'Added', M: 'Modified', D: 'Deleted' };
const SESSION_STATUS = {
  working: { label: 'Working', icon: 'loading', spin: true },
  'needs-you': { label: 'Needs you', icon: 'bell-dot' },
  idle: { label: 'Idle', icon: 'check' },
  exited: { label: 'Exited', icon: 'debug-stop' },
  error: { label: 'Error', icon: 'error' },
};

function fileIcon(p) {
  const k = kindOf(p);
  if (k === 'markdown') return 'markdown';
  if (k === 'html') return 'globe';
  if (k === 'image') return 'file-media';
  if (extOf(p) === 'json') return 'json';
  if (['js', 'ts', 'tsx', 'jsx', 'py', 'go', 'rs', 'java', 'cs', 'c', 'cpp', 'h', 'rb', 'php', 'css', 'scss', 'sh', 'ps1'].includes(extOf(p))) return 'file-code';
  return 'file';
}

const state = {
  agents: [],            // agents, as installed for the selected shell
  shells: [],
  shellKind: store.get('shellKind', null),
  defaults: null,
  presets: [],
  presetError: '',       // why the presets file could not be read
  editing: null,         // the preset the dialog is editing, or null when it starts a session
  hookAgents: [],        // agents whose hooks the app can install
  sessions: new Map(),   // id -> session ui state
  order: [],
  groups: [],            // of every project, as the main process lists them
  collapsedGroups: store.get('collapsedGroups', []),
  settings: {},          // the main process keeps them
  previous: [],          // closed sessions that can be resumed or started again
  showPrevious: store.get('showPrevious', true),
  activeId: null,
  dialogAgent: 'claude',
  diffInline: store.get('diffInline', false),
  follow: store.get('follow', true),
  outline: store.get('outline', true),
};
const MAX_NEW_TABS = 5;
const pendingData = new Map(); // pty output that arrives before the session object exists

const active = () => state.sessions.get(state.activeId) || null;

// ---------- Monaco ----------

let monaco = null;
let diffEditor = null;
let diffShowing = null; // rel currently in the diff editor
let fileEditor = null;  // read-only view of a file the session did not change
let fileShowing = null;
let mdShowing = null; // rel currently in the markdown preview
const monacoReady = new Promise(resolve => {
  window.require.config({ paths: { vs: '../node_modules/monaco-editor/min/vs' } });
  window.require(['vs/editor/editor.main'], () => {
    monaco = window.monaco;
    monaco.editor.defineTheme('agentterm', {
      base: 'vs-dark', inherit: true, rules: [],
      colors: { 'editor.background': '#1f1f1f', 'editorGutter.background': '#1f1f1f', 'diffEditor.border': '#2b2b2b' },
    });
    monaco.editor.setTheme('agentterm');
    resolve(monaco);
  });
});

function languageFor(p) {
  const e = '.' + extOf(p);
  const lang = monaco.languages.getLanguages().find(l => (l.extensions || []).includes(e));
  return lang ? lang.id : 'plaintext';
}

// ---------- sessions ----------

async function startSession(opts) {
  const r = await api.createSession(opts);
  if (!r.ok) throw new Error(r.error);
  return showSession(r.session);
}

async function resumeSession(id) {
  state.previous = state.previous.filter(p => p.id !== id); // a second click must not start it twice
  renderSessionList();
  const r = await api.resumeSession(id);
  if (r.ok) return showSession(r.session);
  window.alert(r.error);
  state.previous = await api.previousSessions();
  renderSessionList();
}

// `restored` is { status, cols, rows, screen } for a session that ran before this window opened.
function showSession(info, restored) {
  const pane = document.createElement('div');
  pane.className = 'term-pane';
  pane.innerHTML = '<div class="pane-title"></div><div class="term-body"></div>';
  pane.addEventListener('mousedown', () => { if (state.activeId !== info.id) activate(info.id); });
  $('#termHost').append(pane);

  const term = new window.Terminal({
    fontFamily: '"Cascadia Code", "Cascadia Mono", Consolas, monospace',
    fontSize: 13, lineHeight: 1.15, cursorBlink: true, scrollback: 10000, allowProposedApi: true,
    theme: {
      background: '#1f1f1f', foreground: '#cccccc', cursor: '#aeafad', selectionBackground: '#264f78',
      black: '#000000', red: '#cd3131', green: '#0dbc79', yellow: '#e5e510', blue: '#2472c8', magenta: '#bc3fbc', cyan: '#11a8cd', white: '#e5e5e5',
      brightBlack: '#666666', brightRed: '#f14c4c', brightGreen: '#23d18b', brightYellow: '#f5f543', brightBlue: '#3b8eea', brightMagenta: '#d670d6', brightCyan: '#29b8db', brightWhite: '#e5e5e5',
    },
  });
  const fit = new window.FitAddon.FitAddon();
  term.loadAddon(fit);

  const ses = {
    info, term, fit, pane,
    changes: [], unclearChanges: [], othersChanges: [], plans: [], comments: [], usage: new Map(), pullRequest: null, showUnclear: true, showOthers: false, openTabs: [], activeTab: null, status: restored?.status ?? 'idle',
  };
  if (restored?.screen) {
    ses.isRestoring = true; // the screen only fits the size it was drawn for
    term.resize(restored.cols, restored.rows);
    term.write(restored.screen, () => { ses.isRestoring = false; panes.fit(); });
  }
  state.sessions.set(info.id, ses);
  state.order.push(info.id);
  groups.sortSessions();

  term.onData(d => api.write(info.id, d));
  terminalInput.attachClipboard(term, pane);
  terminalInput.attachLinks(term, pane, {
    findLinks: text => api.findLinks(info.id, text),
    open: link => (link.type === 'url' ? api.openExternal(link.url) : openOutput(link.ref, viewFor(ses, link.ref), link.line)),
    openUri: uri => followLink(uri, uri),
  });

  activate(info.id);
  term.open(pane.querySelector('.term-body'));
  for (const chunk of pendingData.get(info.id) || []) term.write(chunk);
  pendingData.delete(info.id);
  panes.fit();
  term.focus();

  if (!restored) {
    const recent = store.get('recentFolders', []).filter(f => f !== info.folder);
    store.set('recentFolders', [info.folder, ...recent].slice(0, 6));
  }
  return ses;
}

async function closeSession(id) {
  const ses = state.sessions.get(id);
  if (!ses || !markdownEditor.canClose(ses.openTabs)) return;
  await api.killSession(id);
  ses.term.dispose();
  ses.pane.remove();
  state.sessions.delete(id);
  state.order = state.order.filter(x => x !== id);
  const next = panes.remove(id, ses.info.project);
  activate(state.activeId === id ? next : state.activeId);
}

function activate(id) {
  panes.show(id);
  state.activeId = id;
  panes.render();
  document.body.classList.toggle('has-sessions', state.sessions.size > 0);
  diffShowing = null;
  renderAll();
  requestAnimationFrame(() => { if ($('#quickPick').hidden) focusTerminal(); });
}

function activateBy(delta) {
  const i = state.order.indexOf(state.activeId);
  activate(state.order[(i + delta + state.order.length) % state.order.length]);
}

const focusTerminal = () => active()?.term.focus();

function renameSession() {
  const { id, name } = active().info;
  askName('Rename to', 'Session name', name, text => api.renameSession(id, text));
}

// ---------- rendering: chrome ----------

function renderAll() {
  renderTermTabs();
  renderSessionList();
  renderChanges();
  renderOutputs();
  renderStatus();
  renderTitle();
}

function sessionDot(s) {
  return `<span class="dot ${s.status}" title="${SESSION_STATUS[s.status].label}"></span>`;
}

function renderTitle() {
  const s = active();
  $('#ccLabel').textContent = s ? `${s.info.name} — ${baseName(s.info.folder)}` : 'Start an agent session…';
}

function renderTermTabs() {
  panes.renderTitles();
  const host = $('#termTabs');
  host.innerHTML = panes.idsIn(active()?.info.project).map(id => {
    const s = state.sessions.get(id);
    return `<div class="tab ${id === state.activeId ? 'active' : ''}" data-id="${id}" title="${esc(s.info.name)} — ${esc(s.info.command || 'shell')} — ${esc(s.info.cwd)}">
      ${sessionDot(s)} ${icon(s.info.agent.icon)} <span class="label">${esc(s.info.name)}</span>
      <button class="icon-btn small close" data-close="${id}" title="Close session">${icon('close')}</button></div>`;
  }).join('') + `<button class="icon-btn" style="margin:5px 6px" data-act="new" title="New Agent Session (Ctrl+Shift+N)">${icon('add')}</button>`;
}

function renderSessionList() {
  $('#sessionList').innerHTML = liveRows() + previousRows();
}

function previousRows() {
  if (!state.previous.length) return '';
  const group = p => { const g = groups.of(p.id); return g ? `${esc(g.name)} · ` : ''; };
  const rows = state.previous.map(p => `<div class="row session-row" data-act="resume:${p.id}" title="${p.resumes ? 'Resume this conversation' : 'Start again in the same folder'} — ${esc(p.folder)}">
      ${icon(p.agent.icon)}
      <div class="info"><span class="label">${esc(p.name)}</span>
        <span class="sub">${esc(p.agent.name)} · ${esc(baseName(p.folder))} · ${group(p)}${new Date(p.startedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span></div>
      <div class="row-actions"><button class="icon-btn small" data-act="forget:${p.id}" title="Remove from this list">${icon('close')}</button></div></div>`);
  return `<div class="row others" data-act="previousSessions">${icon(state.showPrevious ? 'chevron-down' : 'chevron-right')}<span class="label muted">Previous (${rows.length})</span></div>`
    + (state.showPrevious ? rows.join('') : '');
}

const projects = () => [...new Set(state.order.map(id => state.sessions.get(id).info.project))];

function togglePrevious() { state.showPrevious = !state.showPrevious; store.set('showPrevious', state.showPrevious); renderSessionList(); }

function liveRows() {
  if (state.isUnanswered) return `<div class="placeholder">${icon('warning')} Agents that were left running do not answer yet. They are listed here as soon as they do.<br><a data-act="endUnanswered">End them</a></div>`;
  if (!state.sessions.size) return `<div class="placeholder">No agents running.<br><a data-act="new">Start an agent session</a></div>`;
  return projects().map(project => `<div class="row project ${project === active()?.info.project ? 'current' : ''}" data-act="project:${esc(project)}" title="${esc(project)}">
      ${icon('folder')}<span class="label">${esc(baseName(project))}</span>
      <div class="row-actions"><button class="icon-btn small" data-act="newGroup:${esc(project)}" title="New group">${icon('new-folder')}</button></div></div>`
    + panes.idsIn(project).filter(id => !groups.of(id)).map(sessionRow).join('') + groups.inProject(project).map(groups.rows).join('')).join('');
}

function sessionRow(id) {
  const s = state.sessions.get(id);
  const where = s.info.branch ? `${icon('git-branch')} ${esc(s.info.branch)}` : esc(s.info.cwd);
  const n = s.changes.length;
  return `<div class="row session-row ${id === state.activeId ? 'selected' : ''}" data-id="${id}" title="${esc(s.info.name)} — double-click to rename">
    ${sessionDot(s)}
    <div class="info"><span class="label">${esc(s.info.name)} <span class="state ${s.status}">${SESSION_STATUS[s.status].label}</span></span>
      <span class="sub"><span>${where}</span> · ${n} change${n === 1 ? '' : 's'}</span></div>
    <div class="row-actions"><button class="icon-btn small" data-act="move:${id}" title="Move to group">${icon('move')}</button>
      <button class="icon-btn small" data-close="${id}" title="Close session">${icon('close')}</button></div></div>${pullRequest.row(s)}`;
}

function changeRow(c, view, selectedRel) {
  return `<div class="row ${c.status === 'D' ? 'deleted' : ''} ${c.path === selectedRel ? 'selected' : ''}" data-rel="${esc(c.path)}" data-view="${view}" title="${esc(c.path)} • ${CHANGE_LABEL[c.status] || c.status}">
    ${icon(fileIcon(c.path))}<span class="label">${esc(baseName(c.path))}</span><span class="desc">${esc(dirName(c.path))}</span>
    <span class="status st-${c.status}">${c.status}</span></div>`;
}

function planRow(rel, selectedRel) {
  return `<div class="row ${rel === selectedRel ? 'selected' : ''}" data-rel="${esc(rel)}" data-view="${kindOf(rel) === 'text' ? 'file' : 'preview'}" title="${esc(rel)} • Written by the agent for this session">
    ${icon(fileIcon(rel))}<span class="label">${esc(baseName(rel))}</span><span class="desc">${esc(dirName(rel))}</span>
    <span class="status plan">Plan</span></div>`;
}

// A part of the change list that is not known to be this session's.
function changeGroup(command, isShown, label, title, changes, selectedRel) {
  if (!changes.length) return '';
  return `<div class="row others" data-act="${command}" title="${title}">
    ${icon(isShown ? 'chevron-down' : 'chevron-right')}<span class="label muted">${label} (${changes.length})</span></div>`
    + (isShown ? changes.map(c => changeRow(c, 'diff', selectedRel)).join('') : '');
}

function renderChanges() {
  const s = active();
  const changes = s ? s.changes : [];
  const plans = s ? s.plans : [];
  const artifacts = changes.filter(c => c.status !== 'D' && kindOf(c.path) !== 'text' && !plans.includes(c.path));
  const sel = s && s.activeTab;
  $('#changeList').innerHTML = !s
    ? `<div class="placeholder">Files an agent edits show up here.</div>`
    : changes.length || s.unclearChanges.length ? changes.map(c => changeRow(c, 'diff', sel)).join('')
      : `<div class="placeholder">No changes yet. Edits the agent makes in<br><span class="muted">${esc(s.info.root)}</span><br>will appear here live.</div>`;
  if (s) {
    $('#changeList').innerHTML += changeGroup('unclear', s.showUnclear, 'Could be from another session', 'Written while this session and another were both active, or while the app was closed', s.unclearChanges, sel)
      + changeGroup('others', s.showOthers, 'Likely from other sessions', 'Written while this session was quiet and another session was active, or reported by another session\'s agent', s.othersChanges, sel);
  }
  $('#artifactList').innerHTML = !s ? `<div class="placeholder">Plans, markdown, HTML and images the agent writes.</div>`
    : artifacts.length || plans.length ? plans.map(rel => planRow(rel, sel)).join('') + artifacts.map(c => changeRow(c, 'preview', sel)).join('')
      : `<div class="placeholder">No artifacts yet (.md, .html, images).</div>`;
  const setBadge = (el, n) => { el.hidden = !n; el.textContent = n; };
  setBadge($('#changesBadge'), changes.length);
  setBadge($('#artifactsBadge'), plans.length + artifacts.length);
}

function renderStatus() {
  const s = active();
  const L = [], R = [];
  if (s) {
    L.push(`<div class="item remote">${icon(s.info.agent.icon)} ${esc(s.info.name)}</div>`);
    if (s.info.branch) L.push(`<div class="item">${icon('git-branch')} ${esc(s.info.branch)}</div>`);
    if (s.info.worktree) L.push(`<div class="item clickable" data-reveal="${esc(s.info.worktree)}" title="${esc(s.info.worktree)}">${icon('worktree')} worktree</div>`);
    if (s.info.trackedFromRestart) L.push(`<div class="item" title="What the files were like when this session began is not known any more">${icon('warning')} changes since restart only</div>`);
    if (s.info.mode === 'snapshot') L.push(`<div class="item" title="Not a git repo: changes are tracked against a snapshot taken at session start">${icon('eye')} ${s.info.truncated ? 'first 5000 files tracked' : 'snapshot tracking'}</div>`);
    R.push(usageMeter.statusItem(s));
    R.push(`<div class="item">${icon('diff')} ${s.changes.length} change${s.changes.length === 1 ? '' : 's'}</div>`);
    R.push(`<div class="item">${icon(SESSION_STATUS[s.status].icon, SESSION_STATUS[s.status].spin ? 'codicon-modifier-spin' : '')} ${SESSION_STATUS[s.status].label}</div>`);
    R.push(`<div class="item clickable" data-reveal="${esc(s.info.cwd)}" title="Reveal in file explorer">${icon('folder')} ${esc(s.info.cwd)}</div>`);
  } else {
    L.push(`<div class="item remote">${icon('terminal')} AgentTerm</div>`);
    R.push(`<div class="item">${state.agents.filter(a => a.installed && a.bin).length} agent CLIs detected</div>`);
  }
  if (state.isUnanswered) R.push(`<button class="item clickable" data-act="endUnanswered" title="They may still be working, and can keep spending tokens. Click to end them">${icon('warning')} Agents do not answer</button>`);
  if (state.settings.keepAgentsRunning) R.push(`<button class="item clickable" data-act="endAgents" title="Agents keep running, and can keep spending tokens, when the app closes. Click to end them with the app instead">${icon('debug-continue')} Agents outlive the app</button>`);
  $('#statusLeft').innerHTML = L.join('');
  $('#statusRight').innerHTML = R.join('');
  usageMeter.render();
}

// ---------- rendering: outputs panel ----------

let renderToken = 0;

// `beside` keeps the markdown editor next to the view.
function showView(id, beside = false) {
  if (id !== 'frameHost') htmlPreview.close();
  $('#outBody').classList.toggle('editing', beside);
  for (const v of document.querySelectorAll('.out-view')) v.classList.toggle('active', v.id === id);
}

function showMessage(iconName, big, small = '') {
  $('#outEmpty').innerHTML = `${icon(iconName)}<div class="big">${big}</div><div class="small">${small}</div>`;
  showView('outEmpty');
}

const changeFor = (s, rel) => [...s.changes, ...s.unclearChanges, ...s.othersChanges].find(c => c.path === rel);
const TAB_VIEW = { diff: '(diff)', preview: '(preview)', file: '(read-only)', edit: '(editing)' };

function renderOutputTabs(s) {
  $('#outTabs').innerHTML = s ? s.openTabs.map(t => {
    const c = changeFor(s, t.rel);
    return `<div class="tab ${t.rel === s.activeTab ? 'active' : ''}" data-rel="${esc(t.rel)}" title="${esc(t.rel)}">
      ${icon(t.view === 'diff' ? 'git-compare' : fileIcon(t.rel))}
      <span class="label">${esc(baseName(t.rel))}</span>${markdownEditor.isDirty(t) ? '<span class="unsaved" title="Unsaved edits">●</span>' : ''}<span class="tag">${TAB_VIEW[t.view]}</span>
      ${c ? `<span class="status st-${c.status}" style="font-size:11px;font-weight:600">${c.status}</span>` : ''}
      <button class="icon-btn small close" data-close-out="${esc(t.rel)}" title="Close">${icon('close')}</button></div>`;
  }).join('') : '';
}

const isMarkdownPreview = s => sessionTab(s)?.view === 'preview' && kindOf(s.activeTab) === 'markdown';
const isHtmlPreview = s => sessionTab(s)?.view === 'preview' && kindOf(s.activeTab) === 'html';
const isEditing = s => sessionTab(s)?.view === 'edit';
const canEdit = s => Boolean(sessionTab(s)) && !isEditing(s) && kindOf(s.activeTab) === 'markdown';
const hasEdits = s => Boolean(sessionTab(s)) && markdownEditor.isDirty(sessionTab(s));

function hasBothViews(s, { rel }) {
  if (['text', 'image'].includes(kindOf(rel))) return false;
  return Boolean(changeFor(s, rel)) || !s.plans.includes(rel); // a plan outside the project has no earlier version to compare
}

function hasOtherView(s, view) {
  const tab = sessionTab(s);
  return Boolean(tab) && tab.view !== view && hasBothViews(s, tab);
}

function renderToolbar(s, tab) {
  const followBtn = `<button class="icon-btn small ${state.follow ? 'active' : ''}" data-act="follow" title="${state.follow ? 'Following agent: auto-opens files as they change (click to stop)' : 'Follow agent: auto-open files as the agent changes them'}">${icon(state.follow ? 'eye' : 'eye-closed')}</button>`;
  if (!s || !tab) {
    $('#breadcrumbs').innerHTML = s ? `<span class="muted">Outputs</span>` : '';
    $('#outActions').innerHTML = s ? followBtn : '';
    return;
  }
  const c = changeFor(s, tab.rel);
  const plan = s.plans.includes(tab.rel);
  const parts = plan && !c ? [baseName(tab.rel)] : tab.rel.split(/[\\/]/); // agents' folders are long and say little
  $('#breadcrumbs').title = tab.rel;
  $('#breadcrumbs').innerHTML = parts.map((p, i) =>
    (i ? icon('chevron-right') : '') + (i === parts.length - 1 ? `${icon(fileIcon(tab.rel))}<span style="color:var(--fg)">${esc(p)}</span>` : `<span>${esc(p)}</span>`)).join('')
    + (c ? `<span class="pill st-${c.status}">${CHANGE_LABEL[c.status]}</span>` : `<span class="pill">${plan ? 'Plan' : 'Unchanged'}</span>`);
  const acts = [followBtn];
  if (isMarkdownPreview(s)) {
    acts.push(`<button class="icon-btn small ${state.outline ? 'active' : ''}" data-act="outline" title="Toggle outline">${icon('list-tree')}</button>`);
  }
  if (isHtmlPreview(s)) {
    acts.push(tab.network
      ? '<button class="btn small secondary" data-act="blockNetwork" title="This page can reach the network">Block Network</button>'
      : '<button class="btn small secondary" data-act="allowNetwork" title="This page cannot reach the network">Allow Network</button>');
  }
  if (isEditing(s)) {
    acts.push(`<button class="icon-btn small" data-act="saveEdits" title="Save (Ctrl+S)">${icon('save')}</button>`,
      `<button class="icon-btn small active" data-act="stopEdit" title="Stop Editing">${icon('edit')}</button>`);
  } else if (canEdit(s)) acts.push(`<button class="icon-btn small" data-act="edit" title="Edit">${icon('edit')}</button>`);
  if (hasBothViews(s, tab)) {
    acts.push(tab.view === 'diff'
      ? `<button class="icon-btn small" data-act="preview" title="Open Preview">${icon('open-preview')}</button>`
      : `<button class="icon-btn small" data-act="diff" title="Open Changes">${icon('git-compare')}</button>`);
  }
  if (tab.view === 'diff') {
    acts.push(`<button class="icon-btn small" data-act="inline" title="${state.diffInline ? 'Side-by-side view' : 'Inline view'}">${icon(state.diffInline ? 'diff' : 'diff-single')}</button>`);
  }
  acts.push(`<button class="icon-btn small" data-act="reveal" title="Reveal in File Explorer">${icon('folder-opened')}</button>`);
  $('#outActions').innerHTML = acts.join('');
}

async function renderOutputs() {
  const s = active();
  comments.render();
  const tab = sessionTab(s);
  renderOutputTabs(s);
  renderToolbar(s, tab);
  const token = ++renderToken;

  if (!s) return showMessage('git-compare', 'Agent outputs', 'Start a session, then watch diffs, markdown docs, HTML artifacts and images appear here as the agent writes them.');
  if (!tab) {
    return showMessage('eye', s.changes.length ? 'Select a change to inspect it' : 'Waiting for the agent to change something…',
      state.follow ? 'Follow mode is on: files open here automatically as the agent edits them.' : 'Pick a file from Changes or Artifacts in the sidebar.');
  }

  const data = await api.getFile(s.info.id, tab.rel);
  if (token !== renderToken || !data) return;
  const kind = kindOf(tab.rel);

  if (data.tooLarge) return showMessage('warning', 'File too large to display', esc(tab.rel));

  markdownEditor.sync(tab, data);
  const isEdited = tab.draft?.text != null;
  if (['preview', 'edit'].includes(tab.view) && !data.exists && !isEdited) return showMessage('trash', 'File was deleted', esc(tab.rel));
  if (tab.view === 'edit' && (data.binary || !data.isUtf8)) return showMessage('warning', 'Only UTF-8 text can be edited here', esc(tab.rel));
  if (['preview', 'edit'].includes(tab.view) || kind === 'image') {
    if (kind === 'image') {
      $('#imgHost img').src = `${data.fileUrl}?t=${Date.now()}`;
      return showView('imgHost');
    }
    if (kind === 'html') {
      showView('frameHost');
      return htmlPreview.open(data.fileUrl, Boolean(tab.network));
    }
    await monacoReady;
    const { html, headings } = await markdownPreview.render(tab.draft?.text ?? data.modified, { fileUrl: data.fileUrl, monaco });
    if (token !== renderToken) return;
    showMarkdown(tab.rel, data.fileUrl, html, headings, tab.view === 'edit');
    if (tab.view === 'edit') markdownEditor.show(tab);
    return;
  }

  if (data.binary) return showMessage('file-binary', 'Binary file changed', esc(tab.rel));
  await monacoReady;
  if (token !== renderToken) return;
  if (tab.view === 'file') {
    showView('fileHost');
    showFile(tab.rel, data.modified);
  } else {
    showView('diffHost');
    showDiff(tab.rel, data);
  }
  if (tab.line) {
    revealLine(tab.view === 'file' ? fileEditor : tab.isOld ? diffEditor.getOriginalEditor() : diffEditor.getModifiedEditor(), tab.line);
    tab.line = null;
  }
}

function showMarkdown(rel, fileUrl, html, headings, beside) {
  const body = $('#mdBody');
  const keepScroll = mdShowing === rel ? body.scrollTop : 0;
  body.innerHTML = html;
  mdShowing = rel;
  body.dataset.fileUrl = fileUrl;
  const top = Math.min(...headings.map(h => h.level));
  $('#mdOutline').innerHTML = headings.map(h =>
    `<div class="outline-item" data-heading="${esc(h.id)}" style="padding-left:${10 + (h.level - top) * 12}px" title="${esc(h.text)}">${esc(h.text)}</div>`).join('');
  $('#mdOutline').hidden = !state.outline || !headings.length || beside;
  showView('mdHost', beside);
  body.scrollTop = keepScroll;
}

function scrollToHeading(id) {
  const heading = [...$('#mdBody').querySelectorAll('[id]')].find(el => el.id === id);
  if (heading) heading.scrollIntoView({ block: 'start' });
}

async function followLink(href, fromUrl) {
  if (/^https?:/i.test(href)) return api.openExternal(href);
  const s = active();
  const ref = s && await api.linkedFile(s.info.id, fromUrl, href);
  if (ref) openOutput(ref, viewFor(s, ref));
}

function showFile(rel, text) {
  if (!fileEditor) {
    fileEditor = monaco.editor.create($('#fileHost'), {
      theme: 'agentterm', automaticLayout: true, readOnly: true, minimap: { enabled: false },
      scrollBeyondLastLine: false, fontSize: 13, fontFamily: '"Cascadia Code", Consolas, monospace',
    });
  }
  const current = fileEditor.getModel();
  if (current && fileShowing === rel) {
    if (current.getValue() !== text) current.setValue(text);
    return;
  }
  fileEditor.setModel(monaco.editor.createModel(text, languageFor(rel)));
  if (current) current.dispose();
  fileShowing = rel;
}

function revealLine(editor, line) {
  editor.setPosition({ lineNumber: line, column: 1 });
  editor.revealLineInCenter(line);
}

function showDiff(rel, data) {
  if (!diffEditor) {
    diffEditor = monaco.editor.createDiffEditor($('#diffHost'), {
      theme: 'agentterm', automaticLayout: true, readOnly: true, originalEditable: false,
      renderSideBySide: !state.diffInline, useInlineViewWhenSpaceIsLimited: true,
      minimap: { enabled: false }, scrollBeyondLastLine: false, fontSize: 13, glyphMargin: true,
      fontFamily: '"Cascadia Code", Consolas, monospace', renderOverviewRuler: true,
      hideUnchangedRegions: { enabled: true, contextLineCount: 3 },
    });
    comments.watchDiff(diffEditor);
  }
  const current = diffEditor.getModel();
  if (current && diffShowing === rel) {
    // Same file re-rendered (agent edited it again): update in place to keep scroll position.
    if (current.original.getValue() !== data.original) current.original.setValue(data.original);
    if (current.modified.getValue() !== data.modified) current.modified.setValue(data.modified);
    return;
  }
  const lang = languageFor(rel);
  diffEditor.setModel({
    original: monaco.editor.createModel(data.original, lang),
    modified: monaco.editor.createModel(data.modified, lang),
  });
  if (current) { current.original.dispose(); current.modified.dispose(); }
  diffShowing = rel;
}

// Rendered kinds open as a preview; code opens as a diff when the session changed it.
function viewFor(s, rel) {
  if (kindOf(rel) !== 'text') return 'preview';
  return changeFor(s, rel) ? 'diff' : 'file';
}

// `isOld` counts the line in the diff's old side.
function openOutput(rel, view, line = null, isOld = false) {
  const s = active();
  if (!s) return;
  const existing = s.openTabs.find(t => t.rel === rel);
  if (existing && markdownEditor.isDirty(existing) && !line) view = 'edit';
  if (existing) Object.assign(existing, { view, line, isOld });
  else s.openTabs.push({ rel, view, line, isOld });
  s.activeTab = rel;
  document.body.classList.remove('no-outputs');
  renderChanges();
  renderOutputs();
}

function closeOutput(rel) {
  const s = active();
  if (!s) return;
  const i = s.openTabs.findIndex(t => t.rel === rel);
  if (i < 0 || !markdownEditor.canClose([s.openTabs[i]])) return;
  s.openTabs.splice(i, 1);
  if (s.activeTab === rel) s.activeTab = (s.openTabs[i] || s.openTabs[i - 1] || {}).rel || null;
  renderChanges();
  renderOutputs();
}

// ---------- events from main ----------

api.on('pty:data', ({ id, data }) => {
  const s = state.sessions.get(id);
  if (s) s.term.write(data);
  else { if (!pendingData.has(id)) pendingData.set(id, []); pendingData.get(id).push(data); }
});

api.on('pty:exit', ({ id, exitCode }) => {
  const s = state.sessions.get(id);
  if (!s) return;
  s.term.write(`\r\n\x1b[90m[process exited with code ${exitCode}]\x1b[0m\r\n`);
});

api.on('session:status', ({ id, status }) => {
  const s = state.sessions.get(id);
  if (!s) return;
  s.status = status;
  renderTermTabs(); renderSessionList();
  if (id === state.activeId) renderStatus();
});

api.on('session:reattached', ({ info, ...restored }) => { if (!state.sessions.has(info.id)) showSession(info, restored); });

api.on('host:unanswered', ({ isUnanswered }) => { state.isUnanswered = isUnanswered; renderSessionList(); renderStatus(); });

api.on('session:pullRequest', ({ id, pullRequest: found }) => {
  const s = state.sessions.get(id);
  if (!s) return;
  s.pullRequest = found;
  renderSessionList();
});

api.on('groups:changed', list => groups.update(list));

api.on('session:previous', previous => { state.previous = previous; renderSessionList(); });

api.on('session:usage', ({ id, agent, usage }) => {
  const s = state.sessions.get(id);
  if (!s) return;
  s.usage.delete(agent); // the last to change comes last
  if (usage) s.usage.set(agent, usage);
  if (id === state.activeId) renderStatus();
});

api.on('session:named', ({ id, name }) => {
  const s = state.sessions.get(id);
  if (!s) return;
  s.info.name = name;
  renderTermTabs(); renderSessionList(); renderStatus(); renderTitle();
});

api.on('session:changes', ({ id, branch, changes, touched }) => {
  const s = state.sessions.get(id);
  if (!s) return;
  s.info.branch = branch;
  const ownedAs = owner => changes.filter(c => c.owner === owner);
  Object.assign(s, { changes: ownedAs('own'), unclearChanges: ownedAs('unclear'), othersChanges: ownedAs('others') });
  renderSessionList();
  if (id !== state.activeId) return;

  const live = new Set(s.changes.filter(c => c.status !== 'D').map(c => c.path));
  const touchedChanged = touched.filter(p => live.has(p));
  renderStatus();
  showLatest(s, touchedChanged[touchedChanged.length - 1], touched.includes(s.activeTab) || !touched.length);
});

api.on('session:plans', ({ id, plans, touched }) => {
  const s = state.sessions.get(id);
  if (!s) return;
  // A resumed conversation can bring many files at once; the sidebar lists the rest.
  for (const rel of plans.filter(p => !s.plans.includes(p) && !s.openTabs.some(t => t.rel === p)).slice(0, MAX_NEW_TABS)) {
    s.openTabs.push({ rel, view: viewFor(s, rel), line: null });
    s.activeTab ??= rel;
  }
  s.plans = plans;
  if (id === state.activeId) showLatest(s, touched[0], touched.includes(s.activeTab));
});

// After an update to the active session: follow the agent to the file it wrote, or refresh what is open.
function showLatest(s, latest, activeTabChanged) {
  if (state.follow && !isEditing(s) && latest && latest !== s.activeTab) return openOutput(latest, viewFor(s, latest));
  renderChanges();
  if (s.activeTab && activeTabChanged) renderOutputs();
  else renderOutputTabs(s);
}

// ---------- new session dialog ----------

const lastFolder = () => store.get('recentFolders', [])[0] || state.defaults.cwd;

function openDialog({ agentId, folder = lastFolder(), preset = null } = {}) {
  if (preset) fillDialog({ folder: '', isolate: true, ...preset });
  else fillDialog({ agent: agentId, folder });
  setDialogMode(preset);
  showDialogError('');
  $('#modalBackdrop').hidden = false;
  const first = preset ? $('#presetNameInput') : $('#commandInput');
  first.focus();
  first.select();
}

function fillDialog({ name = '', agent = state.dialogAgent, command, shell = state.shellKind, folder, isolate }) {
  state.dialogAgent = agent;
  renderAgentPicker();
  if (command !== undefined) $('#commandInput').value = command;
  if (isolate !== undefined) $('#isolateInput').checked = isolate;
  $('#presetNameInput').value = name;
  $('#folderInput').value = folder;
  const missing = state.shells.some(s => s.kind === shell) ? [] : [{ kind: shell, name: `${shell} (not found)` }];
  $('#shellInput').innerHTML = [...state.shells, ...missing].map(s => `<option value="${esc(s.kind)}">${esc(s.name)}</option>`).join('');
  $('#shellInput').value = shell;
}

function setDialogMode(preset) {
  state.editing = preset;
  $('#dialogTitle').textContent = !preset ? 'New Agent Session' : preset.name ? 'Edit Preset' : 'New Preset';
  $('#presetFields').hidden = !preset;
  $('#asPresetBtn').hidden = Boolean(preset);
  $('#folderInput').placeholder = preset ? 'The folder you are working in' : 'C:\\path\\to\\project';
  setSubmitButton();
}

function setSubmitButton({ busy = false } = {}) {
  $('#startBtn').disabled = busy;
  $('#startBtn').innerHTML = busy ? 'Starting…' : `${state.editing ? 'Save' : 'Start'} <span class="kbd">Enter</span>`;
}

function showDialogError(message) {
  $('#dialogError').textContent = message;
  $('#dialogError').hidden = !message;
}

function closeDialog() {
  $('#modalBackdrop').hidden = true;
  focusTerminal();
}

function renderAgentPicker() {
  const items = [...state.agents, { id: 'custom', name: 'Custom command…', command: '', icon: 'edit', installed: true }];
  $('#agentPicker').innerHTML = items.map(a => `
    <div class="qi-item ${a.id === state.dialogAgent ? 'selected' : ''}" data-agent="${a.id}">
      ${icon(a.icon)} <span>${esc(a.name)}</span> <span class="cmd">${esc(a.command)}</span>
      <span class="tag ${a.installed ? 'ok' : ''}">${a.id === 'custom' ? '' : a.installed ? (a.bin ? 'installed' : '') : 'not found in this shell'}</span>
    </div>`).join('');
  const a = state.agents.find(x => x.id === state.dialogAgent);
  $('#commandInput').value = a ? a.command : '';
}

async function selectShell(kind) {
  if (state.editing) return; // a preset's shell is its own
  state.shellKind = kind;
  store.set('shellKind', kind);
  const agents = await api.detectAgents(kind);
  if (state.shellKind !== kind) return; // another shell was picked meanwhile
  const command = $('#commandInput').value;
  state.agents = agents;
  renderAgentPicker();
  $('#commandInput').value = command;
}

function moveAgent(delta) {
  const ids = [...state.agents.map(a => a.id), 'custom'];
  const i = (ids.indexOf(state.dialogAgent) + delta + ids.length) % ids.length;
  state.dialogAgent = ids[i];
  renderAgentPicker();
}

async function submitDialog() {
  const answers = {
    agent: state.dialogAgent, command: $('#commandInput').value.trim(), shell: $('#shellInput').value,
    folder: $('#folderInput').value.trim(), isolate: $('#isolateInput').checked,
  };
  setSubmitButton({ busy: true });
  try {
    if (state.editing) await savePreset({ name: $('#presetNameInput').value.trim(), ...answers }, state.editing.name);
    else await launch(answers);
    closeDialog();
  } catch (err) {
    showDialogError(err.message);
  } finally {
    setSubmitButton();
  }
}

const launch = ({ agent, command, shell, folder, isolate }) => startSession({ agentId: agent, command, folder, shellKind: shell, isolate });

// ---------- presets ----------

async function loadPresets() {
  const r = await api.listPresets();
  state.presetError = r.ok ? '' : r.error;
  state.presets = r.ok ? r.presets : [];
  renderWelcome();
}

async function savePreset(preset, previous) {
  const r = await api.savePreset(preset, previous);
  if (!r.ok) throw new Error(r.error);
  await loadPresets();
}

async function removePreset({ name }) {
  if (!window.confirm(`Delete the preset "${name}"?`)) return;
  await api.removePreset(name);
  await loadPresets();
}

async function launchPreset(preset) {
  const settings = { isolate: true, ...preset, folder: preset.folder || active()?.info.folder || lastFolder() };
  try { await launch(settings); }
  catch (err) {
    openDialog();
    fillDialog(settings);
    showDialogError(err.message);
  }
}

// ---------- welcome page ----------

function renderWelcome() {
  const recent = store.get('recentFolders', []);
  $('#welcome').innerHTML = `
    <h1>AgentTerm</h1>
    <div class="tagline">Any CLI coding agent. The terminal is the conversation. Every change stays visible.</div>
    <div class="cols">
      <div>
        ${state.presets.length ? `<h2>Presets</h2>` + state.presets.map(p => `<div class="link-row" data-act="preset:${esc(p.name)}">${icon('bookmark')} ${esc(p.name)} <span class="hint">${esc(p.command)}</span></div>`).join('') : ''}
        ${state.presetError ? `<div class="qi-error">Presets were not loaded. ${esc(state.presetError)}</div>` : ''}
        <h2>Start</h2>
        ${state.agents.map(a => a.installed
          ? `<div class="link-row" data-start="${a.id}">${icon(a.icon)} New ${esc(a.name)} session</div>`
          : `<div class="link-row missing" title="${esc(a.bin)} was not found on PATH">${icon(a.icon)} ${esc(a.name)} <span class="hint">not installed</span></div>`).join('')}
        <div class="link-row" data-start="custom">${icon('edit')} Run any other CLI agent…</div>
        ${recent.length ? `<h2>Recent folders</h2>` + recent.map(f => `<div class="link-row" data-folder="${esc(f)}">${icon('folder')} ${esc(baseName(f))} <span class="hint">${esc(f)}</span></div>`).join('') : ''}
      </div>
      <div>
        <h2>How it works</h2>
        <div class="card">${icon('terminal')}<b>Terminal first.</b> Each agent runs in a real terminal, exactly as it would on its own. Any CLI works.</div>
        <div class="card">${icon('worktree')}<b>Isolated by default.</b> In a git repo, each session gets its own worktree and branch, so parallel agents never collide and every diff is theirs alone.</div>
        <div class="card">${icon('git-compare')}<b>Outputs, live.</b> Changed files, markdown docs, HTML artifacts and images appear in the Outputs panel as the agent writes them. Turn on Follow (${icon('eye')}) to watch in real time.</div>
      </div>
    </div>`;
}

// ---------- layout: sashes and toggles ----------

function initSash(sashId, cssVar, compute) {
  const sash = $(sashId);
  sash.addEventListener('mousedown', e => {
    e.preventDefault();
    sash.classList.add('dragging');
    const move = ev => { document.documentElement.style.setProperty(cssVar, compute(ev) + 'px'); panes.fit(); };
    const up = () => {
      sash.classList.remove('dragging');
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      store.set(cssVar, getComputedStyle(document.documentElement).getPropertyValue(cssVar).trim());
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  });
  const saved = store.get(cssVar, null);
  if (saved) document.documentElement.style.setProperty(cssVar, saved);
}

function toggleSidebar() {
  document.body.classList.toggle('no-sidebar');
  $('#abAgents').classList.toggle('active', !document.body.classList.contains('no-sidebar'));
  requestAnimationFrame(panes.fit);
}

function toggleOutputs() {
  document.body.classList.toggle('no-outputs');
  $('#abOutputs').classList.toggle('active', !document.body.classList.contains('no-outputs'));
  requestAnimationFrame(panes.fit);
}

// ---------- wiring ----------

function wire() {
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-close],[data-close-out],[data-id],[data-rel],[data-start],[data-folder],[data-act],[data-url],[data-heading],[data-reveal],[data-agent]');
    if (!t) return;
    if (t.dataset.close) { e.stopPropagation(); return closeSession(t.dataset.close); }
    if (t.dataset.closeOut) { e.stopPropagation(); return closeOutput(t.dataset.closeOut); }
    if (t.dataset.agent) { state.dialogAgent = t.dataset.agent; renderAgentPicker(); $('#commandInput').focus(); return; }
    if (t.dataset.start) return openDialog({ agentId: t.dataset.start });
    if (t.dataset.folder) return openDialog({ folder: t.dataset.folder });
    if (t.dataset.reveal) return api.reveal(t.dataset.reveal);
    if (t.dataset.heading) return scrollToHeading(t.dataset.heading);
    if (t.dataset.act) return runCommand(t.dataset.act);
    if (t.dataset.url) return api.openExternal(t.dataset.url);
    if (t.dataset.id) return activate(t.dataset.id);
    if (t.dataset.rel) {
      if (t.closest('#outTabs')) { active().activeTab = t.dataset.rel; renderChanges(); return renderOutputs(); }
      return openOutput(t.dataset.rel, t.dataset.view === 'diff' && kindOf(t.dataset.rel) === 'image' ? 'preview' : t.dataset.view);
    }
  });

  $('#sessionList').addEventListener('dblclick', e => { if (!e.target.closest('button') && e.target.closest('[data-id]')) runCommand('rename'); });
  $('#mdBody').addEventListener('click', e => {
    const a = e.target.closest('a[href]');
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute('href');
    if (href.startsWith('#')) scrollToHeading(markdownPreview.ID_PREFIX + decodeURIComponent(href.slice(1)));
    else followLink(href, $('#mdBody').dataset.fileUrl);
  });
  $('#shellInput').onchange = e => selectShell(e.target.value);
  $('#cancelBtn').onclick = closeDialog;
  $('#asPresetBtn').onclick = () => { setDialogMode({}); $('#presetNameInput').focus(); };
  window.addEventListener('focus', loadPresets); // the file may have been edited meanwhile
  $('#startBtn').onclick = submitDialog;
  $('#browseBtn').onclick = async () => {
    const f = await api.pickFolder($('#folderInput').value);
    if (f) $('#folderInput').value = f;
  };
  $('#modalBackdrop').addEventListener('mousedown', e => { if (e.target.id === 'modalBackdrop') closeDialog(); });
  $('#newSessionDialog').addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); closeDialog(); }
    else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); submitDialog(); }
    else if (e.target.tagName === 'SELECT') return;
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); moveAgent(e.key === 'ArrowDown' ? 1 : -1); }
  });

  quickPick.wire();
  hooksDialog.wire();
  pullRequest.wire();
  comments.wire();
  markdownEditor.wire();
  window.addEventListener('keydown', runShortcut, true);

  new ResizeObserver(() => panes.fit()).observe($('#termHost'));
  initSash('#sashLeft', '--sidebar-w', ev => Math.max(170, Math.min(600, ev.clientX - 48)));
  initSash('#sashRight', '--outputs-w', ev => Math.max(260, Math.min(window.innerWidth - 400, window.innerWidth - ev.clientX)));
}

function toggleFollow() { state.follow = !state.follow; store.set('follow', state.follow); renderOutputs(); }
function toggleOutline() { state.outline = !state.outline; store.set('outline', state.outline); renderOutputs(); }
function toggleUnclear() { const s = active(); s.showUnclear = !s.showUnclear; renderChanges(); }
function toggleOthers() { const s = active(); s.showOthers = !s.showOthers; renderChanges(); }
// Lasts until the tab is closed, also when the agent changes the page.
function allowNetwork(isAllowed) { sessionTab(active()).network = isAllowed; renderOutputs(); }

function switchView(view) { sessionTab(active()).view = view; diffShowing = null; renderOutputs(); }

function toggleInlineDiff() {
  state.diffInline = !state.diffInline;
  store.set('diffInline', state.diffInline);
  if (diffEditor) diffEditor.updateOptions({ renderSideBySide: !state.diffInline });
  renderToolbar(active(), sessionTab(active()));
}

async function revealOutput() {
  const file = await api.getFile(state.activeId, active().activeTab);
  if (file) api.reveal(file.abs);
}

async function keepAgentsRunning(value) {
  const r = await api.keepAgentsRunning(value);
  if (!r.ok) return window.alert(r.error);
  state.settings.keepAgentsRunning = value;
  renderStatus();
}

async function endUnanswered() {
  if (!window.confirm('End the agents that do not answer? What they are doing now is lost.')) return;
  const r = await api.endUnanswered();
  if (!r.ok) window.alert(`The agents were not ended. ${r.error}`);
}

async function init() {
  wire();
  [state.shells, state.defaults, state.settings] = await Promise.all([api.listShells(), api.defaults(), api.settings()]);
  if (!state.shells.some(s => s.kind === state.shellKind)) state.shellKind = state.shells[0].kind;
  state.agents = await api.detectAgents(state.shellKind);
  state.dialogAgent = (state.agents.find(a => a.installed && a.bin) || state.agents[0]).id;
  [state.previous, state.hookAgents, state.groups] = await Promise.all([api.previousSessions(), api.hookAgents(), api.listGroups()]);
  await loadPresets();
  renderAll();
  await api.showAllSessions();
}

// Test hook used by AGENTTERM_SCRIPT debug runs.
window.__agentterm = { state, startSession, closeSession, activate, openOutput, openDialog, viewFor, followLink, ready: init() };
