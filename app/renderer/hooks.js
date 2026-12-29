'use strict';
/* Shows what installing or removing an agent's hooks changes in its settings, then does it. */

const hooksDialog = (() => {
  let plan = null;
  let editor = null;

  async function open(agent) {
    const r = await api.planHooks(agent);
    if (!r.ok) return window.alert(r.error);
    plan = r.plan;
    const verb = plan.installed ? 'Remove' : 'Install';
    $('#hooksTitle').textContent = `${verb} Hooks: ${plan.name}`;
    $('#hooksAbout').textContent = plan.installed
      ? `${plan.name} will no longer report to AgentTerm. Its status is then worked out from the terminal.`
      : `${plan.name} will tell AgentTerm when it starts, stops, needs you or writes a file. Agents started outside AgentTerm report nothing. Applies to agents started from now on.`;
    $('#hooksFile').textContent = `${plan.file}${plan.before ? '' : ' (new file)'}${plan.after ? '' : ' (deleted)'}`;
    $('#hooksApplyBtn').textContent = verb;
    showError('');
    $('#hooksBackdrop').hidden = false;
    await showDiff(plan);
    $('#hooksApplyBtn').focus();
  }

  async function showDiff({ before, after }) {
    await monacoReady;
    editor ??= monaco.editor.createDiffEditor($('#hooksDiff'), {
      theme: 'agentterm', automaticLayout: true, readOnly: true, renderSideBySide: false, minimap: { enabled: false },
      scrollBeyondLastLine: false, fontSize: 12, wordWrap: 'on', hideUnchangedRegions: { enabled: true, contextLineCount: 3 },
    });
    const last = editor.getModel();
    editor.setModel({ original: monaco.editor.createModel(before, 'json'), modified: monaco.editor.createModel(after, 'json') });
    last?.original.dispose();
    last?.modified.dispose();
  }

  function showError(message) {
    $('#hooksError').textContent = message;
    $('#hooksError').hidden = !message;
  }

  function close() {
    $('#hooksBackdrop').hidden = true;
    focusTerminal();
  }

  async function apply() {
    const r = await api.applyHooks(plan.agent, plan.before);
    if (r.ok) close(); else showError(r.error);
  }

  function wire() {
    $('#hooksCancelBtn').onclick = close;
    $('#hooksApplyBtn').onclick = apply;
    $('#hooksBackdrop').addEventListener('mousedown', e => { if (e.target.id === 'hooksBackdrop') close(); });
    $('#hooksDialog').addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); close(); } });
  }

  return { open, wire };
})();
