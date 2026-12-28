'use strict';
/* Groups of sessions in the sidebar. The main process keeps them, the window only which ones are collapsed. */

const groups = (() => {
  const STATES = ['needs-you', 'error', 'working', 'idle', 'exited']; // most urgent first

  const of = sessionId => state.groups.find(g => g.sessions.includes(sessionId));
  const inProject = project => state.groups.filter(g => g.project === project);
  const listed = () => projects().flatMap(inProject);
  const isCollapsed = g => state.collapsedGroups.includes(g.id);
  const openIds = g => state.order.filter(id => g.sessions.includes(id));

  function stateCounts(ids) {
    const count = status => ids.filter(id => state.sessions.get(id).status === status).length;
    return STATES.filter(count).map(status => `<span class="state ${status}">${count(status)} ${SESSION_STATUS[status].label}</span>`).join(' · ') || 'No sessions';
  }

  function rows(g) {
    const ids = openIds(g);
    const title = isCollapsed(g) ? 'Expand' : 'Collapse';
    const header = `<div class="row group ${isCollapsed(g) ? 'session-row' : ''} ${isCollapsed(g) && ids.includes(state.activeId) ? 'selected' : ''}" data-act="toggleGroup:${g.id}" title="${title} ${esc(g.name)}">
      ${icon(isCollapsed(g) ? 'chevron-right' : 'chevron-down')}
      <div class="info"><span class="label">${esc(g.name)} <span class="muted">(${ids.length})</span></span>${isCollapsed(g) ? `<span class="sub">${stateCounts(ids)}</span>` : ''}</div>
      <div class="row-actions"><button class="icon-btn small" data-act="renameGroup:${g.id}" title="Rename group">${icon('edit')}</button>
        <button class="icon-btn small" data-act="removeGroup:${g.id}" title="Remove group. Its sessions keep running">${icon('close')}</button></div></div>`;
    return isCollapsed(g) ? header : `${header}<div class="grouped">${ids.map(sessionRow).join('')}</div>`;
  }

  // Sessions of one project stay together: first those without a group, then group by group.
  function sortSessions() {
    const order = projects();
    const projectAt = id => order.indexOf(state.sessions.get(id).info.project);
    const groupAt = id => state.groups.indexOf(of(id));
    state.order.sort((a, b) => projectAt(a) - projectAt(b) || groupAt(a) - groupAt(b));
  }

  function update(list) {
    state.groups = list;
    sortSessions();
    renderTermTabs();
    renderSessionList();
  }

  // The new list arrives as an event.
  async function change(request) {
    const r = await request;
    if (!r.ok) window.alert(r.error);
    return r;
  }

  function toggle(id) {
    const others = state.collapsedGroups.filter(other => other !== id);
    state.collapsedGroups = others.length < state.collapsedGroups.length ? others : [...others, id];
    store.set('collapsedGroups', state.collapsedGroups);
    renderSessionList();
  }

  const create = project => askName('Create group', 'Group name', '', name => change(api.createGroup(project, name)));
  const rename = g => askName('Rename to', 'Group name', g.name, name => change(api.renameGroup(g.id, name)));
  const remove = g => change(api.removeGroup(g.id));

  async function moveToNew(sessionId, project, name) {
    const r = await change(api.createGroup(project, name));
    if (r.ok) change(api.moveToGroup(sessionId, r.group.id));
  }

  function move(sessionId) {
    const { project, name: sessionName } = state.sessions.get(sessionId).info;
    const current = of(sessionId);
    const known = [
      ...inProject(project).filter(g => g !== current).map(g => ({ title: g.name, run: () => change(api.moveToGroup(sessionId, g.id)) })),
      ...(current ? [{ title: 'Take Out of Its Group', run: () => change(api.moveToGroup(sessionId, null)) }] : []),
    ];
    quickPick.open(text => {
      const name = text.trim();
      const isNew = name && !inProject(project).some(g => g.name === name);
      return [...matching(known)(text), ...(isNew ? [{ title: `New group "${name}"`, run: () => moveToNew(sessionId, project, name) }] : [])];
    }, `Move "${sessionName}" to a group, or type a new name`);
  }

  // The same group name is likely in several projects, so the titles say which one.
  const commands = () => [
    ...projects().map(p => ({ id: `newGroup:${p}`, title: `New Group in ${baseName(p)}…`, run: () => create(p) })),
    ...state.order.map(id => ({ id: `move:${id}`, title: `Move Session to Group: ${state.sessions.get(id).info.name}…`, run: () => move(id) })),
    ...listed().flatMap(g => [
      { id: `toggleGroup:${g.id}`, title: `${isCollapsed(g) ? 'Expand' : 'Collapse'} Group: ${g.name} (${baseName(g.project)})`, run: () => toggle(g.id) },
      { id: `renameGroup:${g.id}`, title: `Rename Group: ${g.name} (${baseName(g.project)})…`, run: () => rename(g) },
      { id: `removeGroup:${g.id}`, title: `Remove Group: ${g.name} (${baseName(g.project)})`, run: () => remove(g) },
    ]),
  ];

  return { commands, inProject, of, rows, sortSessions, update };
})();
