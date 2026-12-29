'use strict';
/* Every action in the app is a command. Buttons name one with data-act; shortcuts and the palette read the same table. */

const sessionTab = s => s && s.openTabs.find(t => t.rel === s.activeTab);
const hasSession = () => Boolean(active());
const hasTab = () => Boolean(sessionTab(active()));

const COMMANDS = [
  { id: 'palette', title: 'Show All Commands', keys: 'Ctrl+Shift+P', run: () => showPalette() },
  { id: 'new', title: 'New Agent Session…', keys: 'Ctrl+Shift+N', run: () => openDialog() },
  { id: 'close', title: 'Close Session', keys: 'Ctrl+Shift+W', when: hasSession, run: () => closeSession(state.activeId) },
  { id: 'keepAgents', title: 'Keep Agents Running When the App Closes', when: () => !state.settings.keepAgentsRunning, run: () => keepAgentsRunning(true) },
  { id: 'endAgents', title: 'End Agents When the App Closes', when: () => state.settings.keepAgentsRunning, run: () => keepAgentsRunning(false) },
  { id: 'endAll', title: 'End All Sessions and Quit', when: () => state.settings.keepAgentsRunning, run: () => api.endSessionsAndQuit() },
  { id: 'endUnanswered', title: 'End Agents That Do Not Answer…', when: () => state.isUnanswered, run: () => endUnanswered() },
  { id: 'rename', title: 'Rename Session…', when: hasSession, run: () => renameSession() },
  { id: 'previousSessions', title: 'Show or Hide Previous Sessions', when: () => state.previous.length > 0, run: () => togglePrevious() },
  { id: 'next', title: 'Next Session', keys: 'Ctrl+PageDown', when: hasSession, run: () => activateBy(1) },
  { id: 'previous', title: 'Previous Session', keys: 'Ctrl+PageUp', when: hasSession, run: () => activateBy(-1) },
  { id: 'single', title: 'Show One Session', run: () => panes.setLayout('single') },
  { id: 'columns', title: 'Split Side by Side', run: () => panes.setLayout('columns') },
  { id: 'rows', title: 'Split Top and Bottom', run: () => panes.setLayout('rows') },
  { id: 'grid', title: 'Show a 2x2 Grid', run: () => panes.setLayout('grid') },
  { id: 'maximize', title: 'Maximize or Restore Pane', keys: 'Ctrl+Shift+Enter', when: () => hasSession() && panes.layout !== 'single', run: () => panes.toggleMaximized() },
  { id: 'sidebar', title: 'Toggle Sidebar', keys: 'Ctrl+B', run: () => toggleSidebar() },
  { id: 'outputs', title: 'Toggle Outputs', keys: 'Ctrl+Alt+B', run: () => toggleOutputs() },
  { id: 'pullRequest', title: 'Create Pull Request…', when: () => active()?.info.mode === 'git' && !active().pullRequest, run: () => pullRequest.open() },
  { id: 'openPullRequest', title: 'Open Pull Request in Browser', when: () => Boolean(active()?.pullRequest), run: () => api.openExternal(active().pullRequest.url) },
  { id: 'refresh', title: 'Refresh Changes', when: hasSession, run: () => api.refresh(state.activeId) },
  { id: 'unclear', title: 'Show or Hide Changes That Could Be from Another Session', when: () => active()?.unclearChanges.length > 0, run: () => toggleUnclear() },
  { id: 'others', title: 'Show or Hide Changes Likely from Other Sessions', when: () => active()?.othersChanges.length > 0, run: () => toggleOthers() },
  { id: 'usage', title: 'Show or Hide Usage', when: hasSession, run: () => usageMeter.toggle() },
  { id: 'follow', title: 'Toggle Follow Mode', when: hasSession, run: () => toggleFollow() },
  { id: 'outline', title: 'Toggle Document Outline', when: () => isMarkdownPreview(active()), run: () => toggleOutline() },
  { id: 'allowNetwork', title: 'Allow Network Access for This Page', when: () => isHtmlPreview(active()) && !sessionTab(active()).network, run: () => allowNetwork(true) },
  { id: 'blockNetwork', title: 'Block Network Access for This Page', when: () => isHtmlPreview(active()) && sessionTab(active()).network, run: () => allowNetwork(false) },
  { id: 'preview', title: 'Open Preview', when: () => hasOtherView(active(), 'preview'), run: () => switchView('preview') },
  { id: 'diff', title: 'Open Changes', when: () => hasOtherView(active(), 'diff'), run: () => switchView('diff') },
  { id: 'edit', title: 'Edit Markdown', when: () => canEdit(active()), run: () => markdownEditor.toggle() },
  { id: 'stopEdit', title: 'Stop Editing Markdown', when: () => isEditing(active()), run: () => markdownEditor.toggle() },
  { id: 'saveEdits', title: 'Save Document', when: () => hasEdits(active()), run: () => markdownEditor.save() },
  { id: 'discardEdits', title: 'Discard Edits to Document', when: () => hasEdits(active()), run: () => markdownEditor.discard() },
  { id: 'inline', title: 'Toggle Inline or Side-by-Side Diff', when: () => sessionTab(active())?.view === 'diff', run: () => toggleInlineDiff() },
  { id: 'comment', title: 'Comment on Selected Text or Diff Line', keys: 'Ctrl+Alt+M', when: () => comments.canAdd(), run: () => comments.addHere() },
  { id: 'sendComments', title: 'Send Comments to the Agent', when: () => comments.canSend(active()), run: () => comments.send() },
  { id: 'closeOutput', title: 'Close Output Tab', when: hasTab, run: () => closeOutput(active().activeTab) },
  { id: 'reveal', title: 'Reveal Output in File Explorer', when: hasTab, run: () => revealOutput() },
  { id: 'revealFolder', title: 'Reveal Session Folder in File Explorer', when: hasSession, run: () => api.reveal(active().info.cwd) },
  { id: 'newPreset', title: 'New Preset…', run: () => openDialog({ preset: {} }) },
  { id: 'devtools', title: 'Toggle Developer Tools', keys: 'F12', run: () => api.toggleDevTools() },
];

// What can be done right now, including the commands for each preset, session, agent and recent folder.
function availableCommands() {
  return [
    ...state.presets.map((p, i) => ({ id: `preset:${p.name}`, title: `Launch Preset: ${p.name}`, digit: i < 9 ? String(i + 1) : undefined, run: () => launchPreset(p) })),
    ...(state.presetError ? [{ id: 'presetError', title: 'Presets Were Not Loaded. Show Why…', run: () => window.alert(state.presetError) }] : []),
    ...COMMANDS.filter(c => !c.when || c.when()),
    ...state.order.map((id, i) => ({
      id: `session:${id}`, title: `Go to Session: ${state.sessions.get(id).info.name}`, keys: i < 9 ? `Ctrl+${i + 1}` : undefined, run: () => activate(id),
    })),
    ...groups.commands(),
    ...projects().map(p => ({ id: `project:${p}`, title: `Go to Project: ${baseName(p)}`, run: () => activate(panes.lastActive(p)) })),
    ...state.previous.flatMap(p => [
      { id: `resume:${p.id}`, title: `Resume Session: ${p.name}`, run: () => resumeSession(p.id) },
      { id: `forget:${p.id}`, title: `Remove from Previous Sessions: ${p.name}`, run: () => api.forgetSession(p.id) },
    ]),
    ...state.agents.filter(a => a.installed).map(a => ({ id: `start:${a.id}`, title: `New ${a.name} Session…`, run: () => openDialog({ agentId: a.id }) })),
    ...state.hookAgents.map(a => ({ id: `hooks:${a.id}`, title: `Install or Remove Hooks for ${a.name}…`, run: () => hooksDialog.open(a.id) })),
    { id: 'start:custom', title: 'New Session with Another Command…', run: () => openDialog({ agentId: 'custom' }) },
    ...store.get('recentFolders', []).map(f => ({ id: `folder:${f}`, title: `New Session in ${f}…`, run: () => openDialog({ folder: f }) })),
    ...state.presets.flatMap(p => [
      { id: `editPreset:${p.name}`, title: `Edit Preset: ${p.name}…`, run: () => openDialog({ preset: p }) },
      { id: `removePreset:${p.name}`, title: `Delete Preset: ${p.name}`, run: () => removePreset(p) },
    ]),
  ];
}

const runCommand = id => availableCommands().find(c => c.id === id)?.run();

function pressedKeys(e) {
  const modifiers = [(e.ctrlKey || e.metaKey) && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean);
  return [...modifiers, e.code.replace(/^(Key|Digit)/, '')].join('+');
}

// Runs before the terminal sees the key.
function runShortcut(e) {
  if (document.querySelector('.modal-backdrop:not([hidden])')) return;
  const keys = pressedKeys(e);
  const command = availableCommands().find(c => c.keys === keys);
  if (!command) return;
  e.preventDefault();
  e.stopPropagation();
  command.run();
}

// ---------- quick pick: a list filtered by typing ----------

const quickPick = (() => {
  let itemsFor;
  let shown = [];
  let selected = 0;

  function render() {
    $('#pickList').innerHTML = shown.map((item, i) => `<div class="qi-item ${i === selected ? 'selected' : ''}" data-pick="${i}">
      <span class="label">${esc(item.title)}</span>${item.keys || item.digit ? `<span class="kbd">${esc(item.keys || item.digit)}</span>` : ''}</div>`).join('')
      || `<div class="placeholder">${$('#pickInput').value ? 'No match' : 'Type, then press Enter'}</div>`;
    $('#pickList .selected')?.scrollIntoView({ block: 'nearest' });
  }

  function filter() {
    shown = itemsFor($('#pickInput').value);
    selected = 0;
    render();
  }

  function close() { $('#quickPick').hidden = true; }

  function pick(item) {
    if (!item) return;
    close();
    focusTerminal();
    item.run();
  }

  function wire() {
    $('#pickInput').addEventListener('input', filter);
    // Switching to another window also blurs the input, but leaves it the active element.
    $('#pickInput').addEventListener('blur', () => { if (document.activeElement !== $('#pickInput')) close(); });
    $('#pickInput').addEventListener('keydown', e => {
      if (e.key === 'Escape') { close(); focusTerminal(); }
      else if (e.key === 'Enter') pick(shown[selected]);
      else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && shown.length) {
        selected = (selected + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
        render();
      } else if (!$('#pickInput').value && shown.some(item => item.digit === e.key)) pick(shown.find(item => item.digit === e.key));
      else return;
      e.preventDefault();
    });
    // mousedown, because a click would blur the input first.
    $('#pickList').addEventListener('mousedown', e => {
      e.preventDefault();
      const row = e.target.closest('[data-pick]');
      if (row) pick(shown[row.dataset.pick]);
    });
  }

  // items(text) lists what to offer for the text typed so far, as [{ title, keys, digit, run }].
  // A digit runs its item when it is the first key typed.
  function open(items, placeholder, value = '') {
    itemsFor = items;
    $('#pickInput').placeholder = placeholder;
    $('#pickInput').value = value;
    $('#quickPick').hidden = false;
    filter();
    $('#pickInput').focus();
    $('#pickInput').select();
  }

  return { open, wire };
})();

// Keeps the items whose title contains every typed word.
const matching = items => text => {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter(item => words.every(word => item.title.toLowerCase().includes(word)));
};

// Asks for a name in the quick pick, and calls `use` with it.
const askName = (verb, placeholder, value, use) =>
  quickPick.open(text => (text.trim() ? [{ title: `${verb} "${text.trim()}"`, run: () => use(text.trim()) }] : []), placeholder, value);

const showPalette = () => quickPick.open(matching(availableCommands().filter(c => c.id !== 'palette')), 'Type a command');
