'use strict';
/* The pull request dialog, and the line under a session that shows its checks. */

const pullRequest = (() => {
  const ORDER = ['fail', 'cancel', 'pending', 'pass', 'skipping'];
  const WORD = { fail: 'failed', cancel: 'cancelled', pending: 'running', pass: 'passed', skipping: 'skipped' };
  const ICON = { fail: 'error', cancel: 'error', pending: 'sync', pass: 'pass', skipping: 'pass' };

  let draft = null;
  let sessionId = null;

  function row(s) {
    const pr = s.pullRequest;
    if (!pr) return '';
    const count = bucket => pr.checks.filter(c => c.bucket === bucket).length;
    const found = pr.checks ? ORDER.filter(count) : [];
    const text = !pr.checks ? 'checks not available' : found.map(bucket => `${count(bucket)} ${WORD[bucket]}`).join(', ') || 'no checks';
    const details = pr.checks ? pr.checks.map(c => `${WORD[c.bucket] ?? c.bucket}: ${c.name}`).join('\n') : pr.error;
    return `<div class="row pull-request ${found[0] ?? ''}" data-url="${esc(pr.url)}" title="${esc(`Open ${pr.url}\n${details}`)}">
      ${icon(ICON[found[0]] ?? 'git-pull-request')}<span class="label">#${pr.number} · ${esc(text)}</span></div>`;
  }

  async function open() {
    sessionId = state.activeId;
    const r = await api.draftPullRequest(sessionId);
    if (!r.ok) return window.alert(r.error);
    draft = r.draft;
    $('#prBranch').textContent = `${draft.branch} into`;
    $('#prBase').value = draft.base;
    $('#prTitle').value = draft.title;
    $('#prBody').value = draft.body;
    $('#prFiles').textContent = filesText(draft);
    showError('');
    setBusy(false);
    $('#prBackdrop').hidden = false;
    $('#prTitle').select();
  }

  function filesText({ files, leftOut }) {
    const list = paths => `${paths.length} file${paths.length === 1 ? '' : 's'}`;
    const commits = files.length ? `Commits ${list(files)} first: ${files.map(f => f.path).join(', ')}.` : leftOut.length ? 'Commits no files.' : 'Everything is committed already.';
    return leftOut.length ? `${commits}\nLeaves out ${list(leftOut)} that could be from another session: ${leftOut.join(', ')}.` : commits;
  }

  function showError(message) {
    $('#prError').textContent = message;
    $('#prError').hidden = !message;
  }

  function setBusy(isBusy) {
    $('#prCreateBtn').disabled = isBusy;
    $('#prCreateBtn').textContent = isBusy ? 'Creating…' : 'Push and Create';
  }

  function close() {
    $('#prBackdrop').hidden = true;
    focusTerminal();
  }

  async function create() {
    setBusy(true);
    showError('');
    const r = await api.createPullRequest(sessionId, {
      branch: draft.branch, files: draft.files.map(f => f.path),
      base: $('#prBase').value.trim(), title: $('#prTitle').value.trim(), body: $('#prBody').value,
    });
    setBusy(false);
    if (r.ok) close(); else showError(r.error);
  }

  function wire() {
    $('#prCancelBtn').onclick = close;
    $('#prCreateBtn').onclick = create;
    $('#prDialog').addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); close(); } });
  }

  return { open, row, wire };
})();
