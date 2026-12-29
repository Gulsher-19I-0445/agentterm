'use strict';
/* Edits markdown beside its live preview. An open tab keeps its edits in `tab.draft` until they are saved:
 * { base, text, changedOnDisk }, where `base` is what the file held when the edits began. */

const markdownEditor = (() => {
  const PREVIEW_DELAY_MS = 150;

  let editor = null;
  let showing = null; // the tab in the editor
  let isLoading = false; // the editor is being filled, which is not an edit
  let previewTimer;

  const isDirty = tab => Boolean(tab.draft) && tab.draft.text !== tab.draft.base;

  // Takes in what the file holds now. Unsaved edits are kept.
  function sync(tab, { exists, modified }) {
    const disk = exists ? modified : null;
    if (!isDirty(tab)) tab.draft = tab.view === 'edit' ? { base: disk, text: disk } : null;
    if (tab.draft) tab.draft.changedOnDisk = disk !== tab.draft.base;
  }

  function create() {
    editor = monaco.editor.create($('#mdEditor'), {
      theme: 'agentterm', automaticLayout: true, minimap: { enabled: false }, scrollBeyondLastLine: false, wordWrap: 'on',
      fontSize: 13, fontFamily: '"Cascadia Code", Consolas, monospace', lineNumbersMinChars: 3, unicodeHighlight: { ambiguousCharacters: false },
    });
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => save());
    editor.onDidChangeModelContent(() => {
      if (isLoading) return;
      showing.draft.text = editor.getModel().getValue(undefined, true);
      renderOutputTabs(active());
      clearTimeout(previewTimer);
      previewTimer = setTimeout(renderOutputs, PREVIEW_DELAY_MS);
    });
  }

  function show(tab) {
    if (!editor) create();
    const { text, changedOnDisk } = tab.draft;
    $('#mdConflict').hidden = !changedOnDisk;
    const model = editor.getModel();
    if (showing === tab && model.getValue(undefined, true) === text) return;
    const view = showing === tab ? editor.saveViewState() : null;
    isLoading = true;
    editor.setModel(monaco.editor.createModel(text, 'markdown'));
    model?.dispose();
    isLoading = false;
    if (view) editor.restoreViewState(view);
    showing = tab;
  }

  async function save() {
    const s = active();
    const tab = sessionTab(s);
    const { text } = tab.draft;
    let expected = tab.draft.base;
    for (;;) {
      const r = await api.saveFile(s.info.id, tab.rel, text, expected);
      if (!r.ok) return window.alert(`${baseName(tab.rel)} was not saved. ${r.error}`);
      if (!r.conflict) break;
      const what = r.disk === null ? 'was deleted while you were editing. Save it again?' : 'changed on disk while you were editing. Overwrite it and lose those changes?';
      if (!window.confirm(`${baseName(tab.rel)} ${what}`)) return;
      expected = r.disk;
    }
    if (tab.draft) tab.draft.base = text;
    renderOutputs();
  }

  function discard() {
    sessionTab(active()).draft = null;
    renderOutputs();
  }

  function toggle() {
    const tab = sessionTab(active());
    switchView(tab.view === 'edit' ? 'preview' : 'edit');
  }

  // False when the user wants to keep unsaved edits that closing these tabs would lose.
  function canClose(tabs) {
    const names = tabs.filter(isDirty).map(t => baseName(t.rel));
    return !names.length || window.confirm(`Close without saving your edits to ${names.join(', ')}?`);
  }

  function wire() {
    window.addEventListener('beforeunload', e => {
      if ([...state.sessions.values()].some(s => s.openTabs.some(isDirty))) e.preventDefault();
    });
  }

  return { canClose, discard, isDirty, save, show, sync, toggle, wire };
})();
