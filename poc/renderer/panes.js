'use strict';
/* Which sessions the center shows, and where. The active session is always in one of the panes. */

const panes = (() => {
  const LAYOUTS = { single: ['p0'], columns: ['p0 p1'], rows: ['p0', 'p1'], grid: ['p0 p1', 'p2 p3'] };
  const sizeOf = kind => LAYOUTS[kind].join(' ').split(' ').length;

  let layout = 'single';
  let slots = [null]; // session ids; null is an empty pane
  let maximized = false;

  const isShown = id => slots.includes(id) && (!maximized || id === state.activeId);
  const shown = () => [...state.sessions.values()].filter(s => isShown(s.info.id));
  const hidden = () => state.order.filter(id => !slots.includes(id));

  // Called before `id` becomes the active session. It takes an empty pane, or else the active one's.
  function show(id) {
    if (!id || slots.includes(id)) return;
    const empty = slots.indexOf(null);
    slots[empty >= 0 ? empty : Math.max(0, slots.indexOf(state.activeId))] = id;
  }

  // Called after a session was closed. Returns the session to make active when it was the active one.
  function remove(id) {
    const at = slots.indexOf(id);
    if (at >= 0) slots[at] = hidden().pop() ?? null;
    return slots[at] ?? slots.find(Boolean) ?? null;
  }

  function setLayout(kind) {
    layout = kind;
    maximized = false;
    const wanted = [...new Set([...slots, state.activeId, ...state.order])].filter(Boolean);
    const size = sizeOf(kind);
    if (wanted.indexOf(state.activeId) >= size) wanted.unshift(state.activeId);
    slots = Array.from({ length: size }, (_, i) => wanted[i] ?? null);
    render();
  }

  function toggleMaximized() {
    maximized = !maximized;
    render();
  }

  function render() {
    const host = $('#termHost');
    host.style.gridTemplateAreas = maximized ? '"p"' : LAYOUTS[layout].map(row => `"${row}"`).join(' ');
    host.classList.toggle('split', layout !== 'single');
    for (const s of state.sessions.values()) {
      s.pane.classList.toggle('shown', isShown(s.info.id));
      s.pane.classList.toggle('active', s.info.id === state.activeId);
      s.pane.style.gridArea = maximized ? 'p' : `p${slots.indexOf(s.info.id)}`;
    }
    for (const el of host.querySelectorAll('.pane-empty')) el.remove();
    if (!maximized) slots.forEach((id, i) => {
      if (!id) host.insertAdjacentHTML('beforeend', `<div class="pane-empty placeholder" style="grid-area:p${i}"><a data-act="new">Start an agent session</a></div>`);
    });
    for (const kind of Object.keys(LAYOUTS)) document.querySelector(`#titlebar [data-act="${kind}"]`)?.classList.toggle('active', kind === layout);
    renderTitles();
    requestAnimationFrame(fit);
  }

  function renderTitles() {
    for (const s of shown()) {
      const html = `${sessionDot(s)} ${icon(s.info.agent.icon)}<span class="label">${esc(s.info.name)}</span>
        <button class="icon-btn small" data-act="maximize" title="${maximized ? 'Restore' : 'Maximize'} (Ctrl+Shift+Enter)">${icon(maximized ? 'screen-normal' : 'screen-full')}</button>`;
      if (html === s.titleHtml) continue; // replacing a button while it is pressed would lose the click
      s.titleHtml = html;
      s.pane.querySelector('.pane-title').innerHTML = html;
    }
  }

  // Gives each visible terminal, and the program in it, the size of its pane.
  function fit() {
    for (const s of shown()) {
      if (!s.pane.offsetWidth) continue;
      s.fit.fit();
      api.resize(s.info.id, s.term.cols, s.term.rows);
    }
  }

  return { show, remove, setLayout, toggleMaximized, render, renderTitles, fit, get layout() { return layout; } };
})();
