'use strict';
/* Which sessions the center shows, and where. Each project is a workspace with a layout of its own.
 * The active session is always in one of the panes. */

const panes = (() => {
  const LAYOUTS = { single: ['p0'], columns: ['p0 p1'], rows: ['p0', 'p1'], grid: ['p0 p1', 'p2 p3'] };
  const sizeOf = kind => LAYOUTS[kind].join(' ').split(' ').length;

  const workspaces = new Map(); // project -> workspace
  // `slots` holds session ids, and null for an empty pane. `active` is the session used last.
  let current = { project: null, layout: 'single', slots: [null], maximized: false, active: null };

  const isShown = id => current.slots.includes(id) && (!current.maximized || id === state.activeId);
  const shown = () => [...state.sessions.values()].filter(s => isShown(s.info.id));
  const idsIn = project => state.order.filter(id => state.sessions.get(id).info.project === project);

  function open(project) {
    current.project ??= project; // a layout chosen before the first session is for its project
    if (current.project !== project) current = workspaces.get(project) ?? { project, layout: 'single', slots: [null], maximized: false, active: null };
    workspaces.set(project, current);
  }

  // Called before `id` becomes the active session. It takes an empty pane, or else the active one's.
  function show(id) {
    if (!id) return;
    open(state.sessions.get(id).info.project);
    const { slots, active } = current;
    current.active = id;
    if (slots.includes(id)) return;
    const empty = slots.indexOf(null);
    slots[empty >= 0 ? empty : Math.max(0, slots.indexOf(active))] = id;
  }

  // Called after a session of `project` was closed. Returns the session to make active when it was the active one.
  function remove(id, project) {
    const workspace = workspaces.get(project);
    const { slots } = workspace;
    const at = slots.indexOf(id);
    if (at >= 0) slots[at] = idsIn(project).filter(other => !slots.includes(other)).pop() ?? null;
    if (workspace.active === id) workspace.active = slots[at] ?? slots.find(Boolean) ?? null;
    return workspace.active ?? state.order.at(-1) ?? null;
  }

  function setLayout(kind) {
    const wanted = [...new Set([...current.slots, state.activeId, ...idsIn(current.project)])].filter(Boolean);
    const size = sizeOf(kind);
    if (wanted.indexOf(state.activeId) >= size) wanted.unshift(state.activeId);
    Object.assign(current, { layout: kind, maximized: false, slots: Array.from({ length: size }, (_, i) => wanted[i] ?? null) });
    render();
  }

  function toggleMaximized() {
    current.maximized = !current.maximized;
    render();
  }

  function render() {
    const { layout, slots, maximized } = current;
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
        <button class="icon-btn small" data-act="maximize" title="${current.maximized ? 'Restore' : 'Maximize'} (Ctrl+Shift+Enter)">${icon(current.maximized ? 'screen-normal' : 'screen-full')}</button>`;
      if (html === s.titleHtml) continue; // replacing a button while it is pressed would lose the click
      s.titleHtml = html;
      s.pane.querySelector('.pane-title').innerHTML = html;
    }
  }

  // Gives each visible terminal, and the program in it, the size of its pane.
  function fit() {
    for (const s of shown()) {
      if (!s.pane.offsetWidth || s.isRestoring) continue;
      s.fit.fit();
      api.resize(s.info.id, s.term.cols, s.term.rows);
    }
  }

  return {
    show, remove, setLayout, toggleMaximized, render, renderTitles, fit, idsIn,
    get layout() { return current.layout; },
    lastActive: project => workspaces.get(project).active,
  };
})();
