// Named groups of sessions inside a project, kept in groups.json. A group is { id, project, name, sessions }.
// `sessions` holds ids, also of closed sessions, so that a resumed one returns to its group while that exists.

const crypto = require('crypto');
const fs = require('fs');

const without = (group, sessionId) => ({ ...group, sessions: group.sessions.filter(id => id !== sessionId) });

class Groups {
  #file;
  #publish;
  #groups;

  constructor(file, publish) {
    this.#file = file;
    this.#publish = publish;
    try { this.#groups = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (err) {
      this.#groups = [];
      if (err.code !== 'ENOENT') fs.renameSync(file, `${file}.unreadable`);
    }
  }

  // Oldest first.
  list() { return this.#groups; }

  get(id) {
    const group = this.#groups.find(g => g.id === id);
    if (!group) throw new Error('This group no longer exists');
    return group;
  }

  create(project, name) {
    const group = { id: crypto.randomUUID(), project, name, sessions: [] };
    this.#save([...this.#groups, group]);
    return group;
  }

  rename(id, name) {
    const group = this.get(id);
    this.#save(this.#groups.map(g => (g === group ? { ...g, name } : g)));
  }

  remove(id) { this.#save(this.#groups.filter(g => g.id !== id)); }

  removeWhere(isOver) {
    const left = this.#groups.filter(g => !isOver(g));
    if (left.length < this.#groups.length) this.#save(left);
  }

  // A session is in one group at most.
  add(id, sessionId) {
    const group = this.get(id);
    this.#save(this.#groups.map(g => (g === group ? { ...g, sessions: [...without(g, sessionId).sessions, sessionId] } : without(g, sessionId))));
  }

  takeOut(sessionId) {
    if (this.#groups.some(g => g.sessions.includes(sessionId))) this.#save(this.#groups.map(g => without(g, sessionId)));
  }

  // Gives a session's place to the one that continues it.
  replace(sessionId, nextId) {
    const group = this.#groups.find(g => g.sessions.includes(sessionId));
    if (group) this.#save(this.#groups.map(g => (g === group ? { ...g, sessions: g.sessions.map(id => (id === sessionId ? nextId : id)) } : g)));
  }

  #save(groups) {
    fs.writeFileSync(`${this.#file}.new`, JSON.stringify(groups, null, 2));
    fs.renameSync(`${this.#file}.new`, this.#file);
    this.#groups = groups;
    this.#publish(groups);
  }
}

module.exports = { Groups };
