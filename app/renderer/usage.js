'use strict';
/* What the active session's agents used, as they recorded it themselves. */

const usageMeter = (() => {
  const NONE = 'not available';
  const short = n => (n < 1000 ? String(n) : n < 1e6 ? `${(n / 1000).toFixed(1)}k` : `${(n / 1e6).toFixed(1)}M`);
  const percent = u => (u.limit ? `${Math.round((u.context / u.limit) * 100)}%` : null);

  // The status bar shows the agent whose usage changed last.
  function statusItem(s) {
    if (s.info.agent.id === 'shell' && !s.usage.size) return '';
    const u = [...s.usage.values()].at(-1);
    const text = u ? `${short(u.input + u.output)} tokens${percent(u) ? ` · ${percent(u)} context` : ''}` : `Usage ${NONE}`;
    return `<button class="item clickable" data-act="usage" title="Show usage">${icon('dashboard')} ${text}</button>`;
  }

  function rows(u) {
    const exact = n => (n === null ? NONE : n.toLocaleString('en-US'));
    return [
      ['Input tokens', `${exact(u.input)}, of which ${exact(u.cached)} from the cache`],
      ['Output tokens', exact(u.output)],
      ['Context', u.context === null ? NONE : `${exact(u.context)}${u.limit ? ` of ${exact(u.limit)} (${percent(u)})` : `, limit ${NONE}`}`],
      ['Premium requests', exact(u.premiumRequests)],
    ];
  }

  function render() {
    const s = active();
    const panel = $('#usagePanel');
    if (!s) panel.hidden = true;
    if (panel.hidden) return;
    const sections = [...s.usage].map(([agent, u]) => `<h3>${esc(agent)}</h3>
      <table>${rows(u).map(([label, value]) => `<tr><th>${label}</th><td>${value}</td></tr>`).join('')}</table>
      <div class="source">All figures from ${esc(u.source)}</div>`);
    panel.innerHTML = `<div class="sb-header"><span>USAGE</span><button class="icon-btn small" data-act="usage" title="Close">${icon('close')}</button></div>
      <div class="body">${sections.join('') || `<h3>${esc(s.info.agent.name)}</h3><div class="source">Usage ${NONE}: no usage data was found for this session.</div>`}</div>`;
  }

  function toggle() {
    $('#usagePanel').hidden = !$('#usagePanel').hidden;
    render();
  }

  return { render, statusItem, toggle };
})();
